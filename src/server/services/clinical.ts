/**
 * Clinical writes (optometrist + doctor). Every write:
 *   1. locks the visit row and rejects it if the visit is SIGNED (sign-lock lives here, not in the UI),
 *   2. enforces the eye rule (eye-related item -> RE/LE/BE required; otherwise no eye),
 *   3. relies on partial unique indexes for "no duplicates in a visit",
 *   4. writes an audit row with before/after.
 */
import { and, eq, isNull, max } from "drizzle-orm";
import { durationFromStartDate, isQuarterStep, reviewDate, salts, startDateFromDuration } from "@/lib/calc";
import { DEFAULT_REVIEW, type DurationUnit } from "@/lib/config";
import { getDb, type Tx } from "../db";
import {
  complaintMaster,
  complaints,
  diagnoses,
  diagnosisMaster,
  glassRx,
  iopReadings,
  medicineMaster,
  medicines,
  orders,
  packages,
  patientAllergies,
  services,
  surgeryAdvice,
  surgeryBookings,
  visionReadings,
  visits,
} from "../db/schema";
import { audit } from "../lib/audit";
import { today } from "../lib/clock";
import { conflict, notFound, unprocessable, uniqueViolation } from "../lib/errors";
import { lockVisitForClinicalWrite, moveStage, touchVisit, type Visit } from "./visits";

type EyeVal = "RE" | "LE" | "BE";

function checkEye(eyeRelated: boolean, eye: string | null | undefined, what: string, allowed: readonly string[] = ["RE", "LE", "BE"]) {
  if (eyeRelated) {
    if (!eye) throw unprocessable(`${what} is eye-related: choose RE, LE or BE`, { field: "eye" });
    if (!allowed.includes(eye)) throw unprocessable(`Invalid eye "${eye}"`, { field: "eye" });
    return eye;
  }
  return null; // not eye-related -> eye hidden and never stored
}

async function withVisit<T>(visitId: number, userId: number, fn: (tx: Tx, v: Visit) => Promise<T>, dupMsg = "Already added to this visit"): Promise<T> {
  try {
    return await getDb().transaction(async (tx) => {
      const v = await lockVisitForClinicalWrite(tx, visitId);
      const r = await fn(tx, v);
      await touchVisit(tx, v, userId);
      return r;
    });
  } catch (e) {
    if (uniqueViolation(e)) throw conflict(dupMsg);
    throw e;
  }
}

// ------------------------------------------------------------------ complaints
export async function addComplaint(
  visitId: number,
  input: { complaintId: number; durationValue?: number; durationUnit?: DurationUnit; startDate?: string; site?: string | null },
  userId: number,
) {
  return withVisit(
    visitId,
    userId,
    async (tx) => {
      const [m] = await tx.select().from(complaintMaster).where(eq(complaintMaster.id, input.complaintId));
      if (!m || !m.active) throw notFound("Complaint");
      const t = today();
      let value: number, unit: DurationUnit, start: string;
      if (input.startDate) {
        if (input.startDate > t) throw unprocessable("Start date can't be in the future");
        ({ value, unit } = durationFromStartDate(t, input.startDate));
        start = input.startDate;
      } else if (input.durationValue != null && input.durationUnit) {
        value = input.durationValue;
        unit = input.durationUnit;
        start = startDateFromDuration(t, value, unit);
      } else throw unprocessable("Enter a duration or a start date");
      const site = checkEye(m.eyeRelated, input.site, m.name, ["RE", "LE", "BE", "RE>LE", "LE>RE", "NA"]);
      const [c] = await tx
        .insert(complaints)
        .values({ visitId, complaintId: m.id, name: m.name, durationValue: value, durationUnit: unit, startDate: start, site, createdBy: userId, updatedBy: userId })
        .returning();
      await audit(tx, userId, "complaint", c.id, "CREATE", null, c);
      return c;
    },
    "This complaint is already recorded for this visit",
  );
}

export async function updateComplaint(
  visitId: number,
  id: number,
  input: { durationValue?: number; durationUnit?: DurationUnit; startDate?: string; site?: string | null },
  userId: number,
) {
  return withVisit(visitId, userId, async (tx) => {
    const [before] = await tx.select().from(complaints).where(and(eq(complaints.id, id), eq(complaints.visitId, visitId), isNull(complaints.deletedAt)));
    if (!before) throw notFound("Complaint");
    const [m] = await tx.select().from(complaintMaster).where(eq(complaintMaster.id, before.complaintId));
    const t = today();
    let value = before.durationValue, unit = before.durationUnit as DurationUnit, start = before.startDate;
    if (input.startDate) {
      if (input.startDate > t) throw unprocessable("Start date can't be in the future");
      ({ value, unit } = durationFromStartDate(t, input.startDate));
      start = input.startDate;
    } else if (input.durationValue != null && input.durationUnit) {
      value = input.durationValue;
      unit = input.durationUnit;
      start = startDateFromDuration(t, value, unit);
    }
    const site = input.site !== undefined ? checkEye(m.eyeRelated, input.site, m.name, ["RE", "LE", "BE", "RE>LE", "LE>RE", "NA"]) : before.site;
    const [after] = await tx
      .update(complaints)
      .set({ durationValue: value, durationUnit: unit, startDate: start, site, updatedBy: userId, updatedAt: new Date() })
      .where(eq(complaints.id, id))
      .returning();
    await audit(tx, userId, "complaint", id, "UPDATE", before, after);
    return after;
  });
}

async function softDelete<T extends typeof complaints | typeof diagnoses | typeof medicines | typeof orders | typeof iopReadings>(
  tx: Tx,
  table: T,
  entity: string,
  visitId: number,
  id: number,
  userId: number,
) {
  const t = table as typeof complaints;
  const [before] = await tx
    .update(t)
    .set({ deletedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(t.id, id), eq(t.visitId, visitId), isNull(t.deletedAt)))
    .returning();
  if (!before) throw notFound(entity);
  await audit(tx, userId, entity, id, "DELETE", before, null);
}

export const removeComplaint = (visitId: number, id: number, userId: number) =>
  withVisit(visitId, userId, (tx) => softDelete(tx, complaints, "complaint", visitId, id, userId));

// ------------------------------------------------------------------ vision
/** Each cell is independent, so last-write-wins per (kind, eye) cell is safe: two people
 *  editing different cells never overwrite each other. */
export async function upsertVision(
  visitId: number,
  input: { kind: string; eye: "RE" | "LE"; distance?: string | null; near?: string | null },
  userId: number,
) {
  return withVisit(visitId, userId, async (tx) => {
    const set: Record<string, unknown> = { updatedBy: userId, updatedAt: new Date() };
    if (input.distance !== undefined) set.distance = input.distance || null;
    if (input.near !== undefined) set.near = input.near || null;
    const [row] = await tx
      .insert(visionReadings)
      .values({ visitId, kind: input.kind, eye: input.eye, distance: input.distance || null, near: input.near || null, createdBy: userId, updatedBy: userId })
      .onConflictDoUpdate({ target: [visionReadings.visitId, visionReadings.kind, visionReadings.eye], set })
      .returning();
    await audit(tx, userId, "vision", row.id, "UPSERT", null, row);
    return row;
  });
}

// ------------------------------------------------------------------ glass Rx (optimistic lock)
type RxField = "reSph" | "reCyl" | "reAxis" | "reAdd" | "reNearSphOverride" | "leSph" | "leCyl" | "leAxis" | "leAdd" | "leNearSphOverride";
export async function saveGlassRx(visitId: number, input: { version?: number } & Partial<Record<RxField, number | null>>, userId: number) {
  for (const [k, v] of Object.entries(input)) {
    if (k === "version" || v == null) continue;
    if (k.endsWith("Axis")) {
      if (!Number.isInteger(v)) throw unprocessable("Axis must be a whole number");
    } else if (!isQuarterStep(v as number)) throw unprocessable("Lens powers go in 0.25 D steps", { field: k });
  }
  return withVisit(visitId, userId, async (tx) => {
    const [before] = await tx.select().from(glassRx).where(eq(glassRx.visitId, visitId)).for("update");
    const values: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) if (k !== "version") values[k] = v == null ? null : k.endsWith("Axis") ? v : String(v);
    if (!before) {
      const [row] = await tx.insert(glassRx).values({ visitId, ...values, createdBy: userId, updatedBy: userId }).returning();
      await audit(tx, userId, "glass_rx", row.id, "CREATE", null, row);
      return row;
    }
    if (input.version != null && input.version !== before.version) {
      throw conflict("Glass Rx was changed by someone else. Reload to see it.", { currentVersion: before.version });
    }
    const [after] = await tx
      .update(glassRx)
      .set({ ...values, version: before.version + 1, updatedBy: userId, updatedAt: new Date() })
      .where(eq(glassRx.id, before.id))
      .returning();
    await audit(tx, userId, "glass_rx", before.id, "UPDATE", before, after);
    return after;
  });
}

// ------------------------------------------------------------------ IOP
export interface IopInput {
  takenAt: string;
  method: string;
  reIop?: number | null;
  leIop?: number | null;
  reCct?: number | null;
  leCct?: number | null;
  version?: number;
}
const iopValues = (i: IopInput) => ({
  takenAt: i.takenAt,
  method: i.method,
  reIop: i.reIop == null ? null : String(i.reIop),
  leIop: i.leIop == null ? null : String(i.leIop),
  reCct: i.reCct ?? null,
  leCct: i.leCct ?? null,
});
export async function addIop(visitId: number, input: IopInput, userId: number) {
  return withVisit(visitId, userId, async (tx) => {
    const [row] = await tx.insert(iopReadings).values({ visitId, ...iopValues(input), createdBy: userId, updatedBy: userId }).returning();
    await audit(tx, userId, "iop", row.id, "CREATE", null, row);
    return row;
  });
}
export async function updateIop(visitId: number, id: number, input: IopInput, userId: number) {
  return withVisit(visitId, userId, async (tx) => {
    const [before] = await tx.select().from(iopReadings).where(and(eq(iopReadings.id, id), eq(iopReadings.visitId, visitId), isNull(iopReadings.deletedAt))).for("update");
    if (!before) throw notFound("IOP reading");
    if (input.version != null && input.version !== before.version) throw conflict("IOP row was changed by someone else. Reload.", { currentVersion: before.version });
    const [after] = await tx
      .update(iopReadings)
      .set({ ...iopValues(input), version: before.version + 1, updatedBy: userId, updatedAt: new Date() })
      .where(eq(iopReadings.id, id))
      .returning();
    await audit(tx, userId, "iop", id, "UPDATE", before, after);
    return after;
  });
}
export const removeIop = (visitId: number, id: number, userId: number) =>
  withVisit(visitId, userId, (tx) => softDelete(tx, iopReadings, "IOP reading", visitId, id, userId));

// ------------------------------------------------------------------ hand-off
export async function sendToDoctor(visitId: number, userId: number) {
  return getDb().transaction(async (tx) => {
    const v = await lockVisitForClinicalWrite(tx, visitId);
    if (v.stage !== "OPTOM") throw unprocessable(`Patient is already at ${v.stage}`);
    return moveStage(tx, v, "DOCTOR", userId);
  });
}

// ------------------------------------------------------------------ diagnosis
export async function addDiagnosis(visitId: number, input: { diagnosisId: number; eye?: EyeVal | null }, userId: number) {
  return withVisit(
    visitId,
    userId,
    async (tx) => {
      const [m] = await tx.select().from(diagnosisMaster).where(eq(diagnosisMaster.id, input.diagnosisId));
      if (!m || !m.active) throw notFound("Diagnosis");
      const eye = checkEye(m.eyeRelated, input.eye, m.name);
      const [{ seq }] = await tx.select({ seq: max(diagnoses.seq) }).from(diagnoses).where(eq(diagnoses.visitId, visitId));
      const [d] = await tx
        .insert(diagnoses)
        .values({ visitId, diagnosisId: m.id, name: m.name, icd: m.icd, eye, seq: (seq ?? 0) + 1, createdBy: userId, updatedBy: userId })
        .returning();
      await audit(tx, userId, "diagnosis", d.id, "CREATE", null, d);
      return d;
    },
    "This diagnosis is already recorded",
  );
}
export const removeDiagnosis = (visitId: number, id: number, userId: number) =>
  withVisit(visitId, userId, (tx) => softDelete(tx, diagnoses, "diagnosis", visitId, id, userId));

// ------------------------------------------------------------------ medicines + allergy check
async function patientAllergySalts(tx: Tx, patientId: number) {
  const rows = await tx
    .select({ saltNorm: patientAllergies.saltNorm, salt: patientAllergies.salt })
    .from(patientAllergies)
    .where(and(eq(patientAllergies.patientId, patientId), isNull(patientAllergies.deletedAt), eq(patientAllergies.nkda, false)));
  return new Map(rows.map((r) => [r.saltNorm, r.salt ?? r.saltNorm]));
}

export async function addMedicine(
  visitId: number,
  input: { medicineId: number; eye?: EyeVal | null; dose?: string | null; frequency?: string | null; duration?: string | null; overrideReason?: string | null },
  userId: number,
) {
  return withVisit(
    visitId,
    userId,
    async (tx, v) => {
      const [m] = await tx.select().from(medicineMaster).where(eq(medicineMaster.id, input.medicineId));
      if (!m || !m.active) throw notFound("Medicine");
      const eye = checkEye(m.eyeRelated, input.eye, m.name);
      const allergies = await patientAllergySalts(tx, v.patientId);
      const clash = salts(m.salt).filter((s) => allergies.has(s)).map((s) => allergies.get(s)!);
      const [row] = await tx
        .insert(medicines)
        .values({
          visitId,
          medicineId: m.id,
          name: m.name,
          salt: m.salt,
          eye,
          dose: input.dose ?? m.defaultDose,
          frequency: input.frequency ?? m.defaultFrequency,
          duration: input.duration ?? m.defaultDuration,
          overrideReason: input.overrideReason?.trim() || null,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();
      await audit(tx, userId, "medicine", row.id, "CREATE", null, row);
      // The row is stored (so the doctor sees the red row and can Replace / Override),
      // but signing is blocked while the clash has no override reason.
      return { ...row, clash: clash.length > 0, clashSalts: clash, blocking: clash.length > 0 && !row.overrideReason };
    },
    "This medicine is already prescribed",
  );
}

export async function updateMedicine(
  visitId: number,
  id: number,
  input: { eye?: EyeVal | null; dose?: string | null; frequency?: string | null; duration?: string | null; overrideReason?: string | null },
  userId: number,
) {
  return withVisit(visitId, userId, async (tx) => {
    const [before] = await tx.select().from(medicines).where(and(eq(medicines.id, id), eq(medicines.visitId, visitId), isNull(medicines.deletedAt)));
    if (!before) throw notFound("Medicine");
    const [m] = await tx.select().from(medicineMaster).where(eq(medicineMaster.id, before.medicineId));
    const set: Record<string, unknown> = { updatedBy: userId, updatedAt: new Date() };
    if (input.eye !== undefined) set.eye = checkEye(m.eyeRelated, input.eye, m.name);
    for (const k of ["dose", "frequency", "duration"] as const) if (input[k] !== undefined) set[k] = input[k];
    if (input.overrideReason !== undefined) {
      const r = input.overrideReason?.trim() ?? "";
      if (input.overrideReason !== null && r.length < 5) throw unprocessable("Override needs a reason (at least 5 characters)");
      set.overrideReason = r || null;
    }
    const [after] = await tx.update(medicines).set(set).where(eq(medicines.id, id)).returning();
    await audit(tx, userId, "medicine", id, input.overrideReason ? "ALLERGY_OVERRIDE" : "UPDATE", before, after);
    return after;
  });
}
export const removeMedicine = (visitId: number, id: number, userId: number) =>
  withVisit(visitId, userId, (tx) => softDelete(tx, medicines, "medicine", visitId, id, userId));

// ------------------------------------------------------------------ investigations (orders)
export async function addOrder(visitId: number, input: { serviceId: number; eye?: EyeVal | null }, userId: number) {
  return withVisit(
    visitId,
    userId,
    async (tx) => {
      const [s] = await tx.select().from(services).where(eq(services.id, input.serviceId));
      if (!s || !s.active) throw notFound("Service");
      const eye = checkEye(s.eyeRelated, input.eye, s.name);
      const [o] = await tx.insert(orders).values({ visitId, serviceId: s.id, name: s.name, eye, createdBy: userId, updatedBy: userId }).returning();
      await audit(tx, userId, "order", o.id, "CREATE", null, o);
      return o;
    },
    "This investigation is already ordered",
  );
}
export const removeOrder = (visitId: number, id: number, userId: number) =>
  withVisit(visitId, userId, (tx) => softDelete(tx, orders, "order", visitId, id, userId));

// ------------------------------------------------------------------ surgery advised
export async function saveSurgeryAdvice(
  visitId: number,
  input: { packageId: number; eye: EyeVal; priority: "ROUTINE" | "URGENT"; note?: string | null },
  userId: number,
) {
  return withVisit(visitId, userId, async (tx) => {
    const [p] = await tx.select().from(packages).where(eq(packages.id, input.packageId));
    if (!p || !p.active) throw notFound("Package");
    const eye = checkEye(p.eyeRelated, input.eye, p.name) as string;
    const [before] = await tx.select().from(surgeryAdvice).where(eq(surgeryAdvice.visitId, visitId));
    const values = { packageId: p.id, eye, priority: input.priority, note: input.note ?? null, advisedBy: userId, updatedBy: userId, updatedAt: new Date() };
    const [after] = before
      ? await tx.update(surgeryAdvice).set(values).where(eq(surgeryAdvice.id, before.id)).returning()
      : await tx.insert(surgeryAdvice).values({ visitId, ...values, createdBy: userId }).returning();
    await audit(tx, userId, "surgery_advice", after.id, before ? "UPDATE" : "CREATE", before ?? null, after);
    return after;
  });
}
export async function removeSurgeryAdvice(visitId: number, userId: number) {
  return withVisit(visitId, userId, async (tx) => {
    const [b] = await tx.select({ id: surgeryBookings.id }).from(surgeryBookings).where(eq(surgeryBookings.visitId, visitId));
    if (b) throw unprocessable("A booking already exists for this advice");
    const [before] = await tx.delete(surgeryAdvice).where(eq(surgeryAdvice.visitId, visitId)).returning();
    if (!before) throw notFound("Surgery advice");
    await audit(tx, userId, "surgery_advice", before.id, "DELETE", before, null);
  });
}

// ------------------------------------------------------------------ review + sign
export async function setReview(visitId: number, input: { value: number; unit: DurationUnit }, userId: number) {
  if (!Number.isInteger(input.value) || input.value < 1) throw unprocessable("Review needs a number ≥ 1");
  return withVisit(visitId, userId, async (tx, v) => {
    const rd = reviewDate(today(), input.value, input.unit);
    const [after] = await tx
      .update(visits)
      .set({ reviewValue: input.value, reviewUnit: input.unit, reviewDate: rd })
      .where(eq(visits.id, visitId))
      .returning();
    await audit(tx, userId, "visit", visitId, "REVIEW", { reviewDate: v.reviewDate }, { reviewDate: rd });
    return after;
  });
}

/**
 * Sign & complete. Only a doctor (route-level RBAC). Inside one transaction:
 * re-check the allergy clash on the server, lock the record, and route the patient.
 */
export async function signVisit(visitId: number, userId: number) {
  return getDb().transaction(async (tx) => {
    const v = await lockVisitForClinicalWrite(tx, visitId);
    if (v.stage !== "DOCTOR") throw unprocessable("The optometrist hasn't sent this patient to the doctor yet");
    const allergies = await patientAllergySalts(tx, v.patientId);
    const meds = await tx.select().from(medicines).where(and(eq(medicines.visitId, visitId), isNull(medicines.deletedAt)));
    const clashes = meds.filter((m) => !m.overrideReason && salts(m.salt).some((s) => allergies.has(s)));
    if (clashes.length) throw unprocessable("Resolve the allergy clash before signing", { medicines: clashes.map((m) => m.name) });
    const [advice] = await tx.select({ id: surgeryAdvice.id }).from(surgeryAdvice).where(eq(surgeryAdvice.visitId, visitId));
    const t = today();
    const extra: Partial<Visit> = { status: "SIGNED", signedAt: new Date(), signedBy: userId };
    if (!v.reviewDate) Object.assign(extra, { reviewValue: DEFAULT_REVIEW.value, reviewUnit: DEFAULT_REVIEW.unit, reviewDate: reviewDate(t, DEFAULT_REVIEW.value, DEFAULT_REVIEW.unit) });
    await audit(tx, userId, "visit", visitId, "SIGN", { status: v.status }, { status: "SIGNED" });
    return moveStage(tx, v, advice ? "COUNSELOR" : "BILLING", userId, extra);
  });
}

