/** Patients: registration, search, history and allergies (patient-level, carried to every visit). */
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { ageFromDob, dobFromAge, norm } from "@/lib/calc";
import { getDb, type DbOrTx } from "../db";
import { patientAllergies, patientHistory, patients, seriesCounters } from "../db/schema";
import { audit } from "../lib/audit";
import { today } from "../lib/clock";
import { conflict, notFound, unprocessable, uniqueViolation } from "../lib/errors";
import { UHID_SERIES } from "@/lib/config";

/** Gapless counter, row-locked by the UPSERT until the surrounding transaction ends. */
export async function nextCounter(tx: DbOrTx, series: string, fy: string): Promise<number> {
  const [row] = await tx
    .insert(seriesCounters)
    .values({ series, fy, lastValue: 1 })
    .onConflictDoUpdate({
      target: [seriesCounters.series, seriesCounters.fy],
      set: { lastValue: sql`${seriesCounters.lastValue} + 1` },
    })
    .returning({ v: seriesCounters.lastValue });
  return row.v;
}

export interface RegisterInput {
  firstName: string;
  lastName: string;
  gender: "M" | "F" | "O";
  dob?: string | null;
  age?: number | null;
  mobile: string;
  confirmDuplicate?: boolean;
}

export async function registerPatient(input: RegisterInput, userId: number) {
  const t = today();
  let dob: string;
  let dobApprox = false;
  if (input.dob) {
    if (input.dob > t) throw unprocessable("Date of birth can't be in the future");
    dob = input.dob;
  } else if (input.age != null) {
    if (input.age < 0 || input.age > 130) throw unprocessable("Age must be 0–130");
    dob = dobFromAge(input.age, t);
    dobApprox = true;
  } else throw unprocessable("Enter date of birth or age");
  if (!/^\d{10}$/.test(input.mobile)) throw unprocessable("Mobile must be 10 digits");

  const db = getDb();
  if (!input.confirmDuplicate) {
    const dup = await db
      .select({ id: patients.id, uhid: patients.uhid, firstName: patients.firstName, lastName: patients.lastName, dob: patients.dob })
      .from(patients)
      .where(and(eq(patients.mobile, input.mobile), sql`lower(trim(${patients.firstName})) = ${input.firstName.trim().toLowerCase()}`));
    if (dup.length) throw conflict("Likely duplicate: same mobile and first name", { duplicates: dup });
  }

  return db.transaction(async (tx) => {
    const seq = await nextCounter(tx, UHID_SERIES, "all");
    const uhid = `TD${String(seq).padStart(6, "0")}`;
    const [p] = await tx
      .insert(patients)
      .values({
        uhid,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        gender: input.gender,
        dob,
        dobApprox,
        mobile: input.mobile,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    await audit(tx, userId, "patient", p.id, "CREATE", null, { uhid });
    return { ...p, age: ageFromDob(p.dob, t) };
  });
}

export async function searchPatients(q: string) {
  const s = q.trim();
  if (!s) {
    return (await getDb().select().from(patients).orderBy(desc(patients.id)).limit(15)).map(withAge);
  }
  const like = `%${s.replace(/[%_\\]/g, "\\$&")}%`;
  const rows = await getDb()
    .select()
    .from(patients)
    .where(
      or(
        ilike(patients.uhid, like),
        ilike(patients.mobile, like),
        sql`(${patients.firstName} || ' ' || ${patients.lastName}) ilike ${like}`,
      ),
    )
    .orderBy(desc(patients.id))
    .limit(20);
  return rows.map(withAge);
}

function withAge<T extends { dob: string }>(p: T) {
  return { ...p, age: ageFromDob(p.dob, today()) };
}

export async function getPatient(id: number, tx: DbOrTx = getDb()) {
  const [p] = await tx.select().from(patients).where(eq(patients.id, id));
  if (!p) throw notFound("Patient");
  const history = await tx
    .select()
    .from(patientHistory)
    .where(and(eq(patientHistory.patientId, id), isNull(patientHistory.deletedAt)))
    .orderBy(patientHistory.id);
  const allergies = await tx
    .select()
    .from(patientAllergies)
    .where(and(eq(patientAllergies.patientId, id), isNull(patientAllergies.deletedAt)))
    .orderBy(patientAllergies.id);
  return { ...withAge(p), history, allergies };
}

export async function addHistory(
  patientId: number,
  input: { type: "OCULAR" | "SYSTEMIC" | "FAMILY"; name: string; relation?: string | null },
  userId: number,
) {
  if (input.type === "FAMILY" && !input.relation) throw unprocessable("Family history needs a relation");
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      const [h] = await tx
        .insert(patientHistory)
        .values({
          patientId,
          type: input.type,
          name: input.name.trim(),
          nameNorm: norm(input.name),
          relation: input.type === "FAMILY" ? input.relation : null,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();
      await audit(tx, userId, "patient_history", h.id, "CREATE", null, h);
      return h;
    });
  } catch (e) {
    if (uniqueViolation(e)) throw conflict(`"${input.name}" is already recorded`);
    throw e;
  }
}

export async function removeHistory(patientId: number, historyId: number, userId: number) {
  await getDb().transaction(async (tx) => {
    const [before] = await tx
      .update(patientHistory)
      .set({ deletedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(patientHistory.id, historyId), eq(patientHistory.patientId, patientId), isNull(patientHistory.deletedAt)))
      .returning();
    if (!before) throw notFound("History item");
    await audit(tx, userId, "patient_history", historyId, "DELETE", before, null);
  });
}

/** Allergy by salt, or explicit NKDA. NKDA and real allergies are mutually exclusive. */
export async function addAllergy(patientId: number, input: { salt?: string | null; nkda?: boolean }, userId: number) {
  const db = getDb();
  return db.transaction(async (tx) => {
    // serialise allergy edits for this patient
    await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId)).for("update");
    const live = await tx
      .select()
      .from(patientAllergies)
      .where(and(eq(patientAllergies.patientId, patientId), isNull(patientAllergies.deletedAt)));
    if (input.nkda) {
      if (live.some((a) => !a.nkda)) throw unprocessable("Remove recorded allergies before marking NKDA");
      if (live.some((a) => a.nkda)) return live.find((a) => a.nkda)!;
      const [a] = await tx
        .insert(patientAllergies)
        .values({ patientId, salt: null, saltNorm: "nkda", nkda: true, createdBy: userId, updatedBy: userId })
        .returning();
      await audit(tx, userId, "patient_allergy", a.id, "CREATE", null, a);
      return a;
    }
    const salt = input.salt?.trim();
    if (!salt) throw unprocessable("Allergy needs a salt (or choose NKDA)");
    if (live.some((a) => a.saltNorm === norm(salt))) throw conflict(`Allergy to ${salt} is already recorded`);
    // a real allergy replaces an earlier NKDA
    for (const n of live.filter((a) => a.nkda)) {
      await tx.update(patientAllergies).set({ deletedAt: new Date(), updatedBy: userId }).where(eq(patientAllergies.id, n.id));
      await audit(tx, userId, "patient_allergy", n.id, "DELETE", n, null);
    }
    const [a] = await tx
      .insert(patientAllergies)
      .values({ patientId, salt, saltNorm: norm(salt), nkda: false, createdBy: userId, updatedBy: userId })
      .returning();
    await audit(tx, userId, "patient_allergy", a.id, "CREATE", null, a);
    return a;
  });
}

export async function removeAllergy(patientId: number, allergyId: number, userId: number) {
  await getDb().transaction(async (tx) => {
    const [before] = await tx
      .update(patientAllergies)
      .set({ deletedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(patientAllergies.id, allergyId), eq(patientAllergies.patientId, patientId), isNull(patientAllergies.deletedAt)))
      .returning();
    if (!before) throw notFound("Allergy");
    await audit(tx, userId, "patient_allergy", allergyId, "DELETE", before, null);
  });
}

