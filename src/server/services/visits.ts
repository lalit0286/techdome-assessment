/** Visits: idempotent creation, the stage machine, the queue board and the full visit record. */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { correctedIop, fmtRx, nearRx, outOfRange, salts } from "@/lib/calc";
import { getDb, type DbOrTx, type Tx } from "../db";
import {
  billLines,
  bills,
  complaints,
  diagnoses,
  glassRx,
  iopReadings,
  medicines,
  orders,
  packages,
  patientAllergies,
  patients,
  surgeryAdvice,
  surgeryBookings,
  users,
  visionReadings,
  visitStageEvents,
  visits,
} from "../db/schema";
import { audit } from "../lib/audit";
import { today } from "../lib/clock";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { getPatient } from "./patients";

export type Visit = typeof visits.$inferSelect;

/** One visit per patient per day — enforced by the unique index, so double clicks and
 *  concurrent requests all converge on the same row. */
export async function createVisit(patientId: number, doctorId: number, userId: number) {
  const db = getDb();
  const visitDate = today();
  return db.transaction(async (tx) => {
    const [p] = await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
    if (!p) throw notFound("Patient");
    const [doc] = await tx.select().from(users).where(and(eq(users.id, doctorId), eq(users.role, "DOCTOR")));
    if (!doc) throw unprocessable("Pick a doctor");
    const inserted = await tx
      .insert(visits)
      .values({ patientId, doctorId, visitDate, stage: "OPTOM", createdBy: userId, updatedBy: userId })
      .onConflictDoNothing({ target: [visits.patientId, visits.visitDate] })
      .returning();
    if (inserted.length) {
      const v = inserted[0];
      await tx.insert(visitStageEvents).values([
        { visitId: v.id, stage: "REGISTRATION", userId },
        { visitId: v.id, stage: "OPTOM", userId },
      ]);
      await audit(tx, userId, "visit", v.id, "CREATE", null, v);
      return { visit: v, created: true };
    }
    const [existing] = await tx.select().from(visits).where(and(eq(visits.patientId, patientId), eq(visits.visitDate, visitDate)));
    return { visit: existing, created: false };
  });
}

/** Lock a visit row and assert its clinical data is still editable. */
export async function lockVisitForClinicalWrite(tx: Tx, visitId: number): Promise<Visit> {
  const [v] = await tx.select().from(visits).where(eq(visits.id, visitId)).for("update");
  if (!v) throw notFound("Visit");
  if (v.status === "SIGNED") throw unprocessable("This visit is signed. Clinical data is read-only.");
  return v;
}

export async function moveStage(tx: Tx, visit: Visit, to: string, userId: number, extra: Partial<Visit> = {}) {
  const [after] = await tx
    .update(visits)
    .set({ ...extra, stage: to, stageEnteredAt: new Date(), version: visit.version + 1, updatedBy: userId, updatedAt: new Date() })
    .where(eq(visits.id, visit.id))
    .returning();
  await tx.insert(visitStageEvents).values({ visitId: visit.id, stage: to, userId });
  await audit(tx, userId, "visit", visit.id, `STAGE:${visit.stage}->${to}`, { stage: visit.stage, status: visit.status }, { stage: to, status: after.status });
  return after;
}

/** Bump the visit version on every clinical write (used for optimistic concurrency + "last saved"). */
export async function touchVisit(tx: Tx, visit: Visit, userId: number) {
  await tx.update(visits).set({ version: visit.version + 1, updatedBy: userId, updatedAt: new Date() }).where(eq(visits.id, visit.id));
}

/** Queue board for a day: one query with joins (no N+1). */
export async function queue(date = today()) {
  const rows = await getDb()
    .select({
      visitId: visits.id,
      patientId: patients.id,
      uhid: patients.uhid,
      name: sql<string>`${patients.firstName} || ' ' || ${patients.lastName}`,
      gender: patients.gender,
      dob: patients.dob,
      stage: visits.stage,
      status: visits.status,
      stageEnteredAt: visits.stageEnteredAt,
      createdAt: visits.createdAt,
      doctor: users.name,
      hasAllergy: sql<boolean>`exists (select 1 from ${patientAllergies} pa where pa.patient_id = ${patients.id} and pa.deleted_at is null and pa.nkda = false)`,
    })
    .from(visits)
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .innerJoin(users, eq(users.id, visits.doctorId))
    .where(eq(visits.visitDate, date))
    .orderBy(asc(visits.stageEnteredAt));
  return { date, serverTime: new Date().toISOString(), visits: rows };
}

export async function visitsForPatient(patientId: number) {
  return getDb().select().from(visits).where(eq(visits.patientId, patientId)).orderBy(sql`${visits.visitDate} desc`);
}

/** Everything a console needs for one visit, with derived values (Near Rx, corrected IOP,
 *  allergy clashes) computed on the server. */
export async function getVisitFull(visitId: number, tx: DbOrTx = getDb()) {
  const [v] = await tx
    .select({ visit: visits, doctorName: users.name })
    .from(visits)
    .innerJoin(users, eq(users.id, visits.doctorId))
    .where(eq(visits.id, visitId));
  if (!v) throw notFound("Visit");
  const visit = v.visit;
  const patient = await getPatient(visit.patientId, tx);

  const [cs, vr, rxRows, iops, dx, meds, ords, adviceRows, bookingRows, stageEvents, signer] = await Promise.all([
    tx.select().from(complaints).where(and(eq(complaints.visitId, visitId), isNull(complaints.deletedAt))).orderBy(complaints.id),
    tx.select().from(visionReadings).where(eq(visionReadings.visitId, visitId)),
    tx.select().from(glassRx).where(eq(glassRx.visitId, visitId)),
    tx.select().from(iopReadings).where(and(eq(iopReadings.visitId, visitId), isNull(iopReadings.deletedAt))).orderBy(iopReadings.id),
    tx.select().from(diagnoses).where(and(eq(diagnoses.visitId, visitId), isNull(diagnoses.deletedAt))).orderBy(diagnoses.seq),
    tx.select().from(medicines).where(and(eq(medicines.visitId, visitId), isNull(medicines.deletedAt))).orderBy(medicines.id),
    tx.select().from(orders).where(and(eq(orders.visitId, visitId), isNull(orders.deletedAt))).orderBy(orders.id),
    tx
      .select({ advice: surgeryAdvice, packageName: packages.name, advisedByName: users.name })
      .from(surgeryAdvice)
      .innerJoin(packages, eq(packages.id, surgeryAdvice.packageId))
      .innerJoin(users, eq(users.id, surgeryAdvice.advisedBy))
      .where(eq(surgeryAdvice.visitId, visitId)),
    tx.select().from(surgeryBookings).where(eq(surgeryBookings.visitId, visitId)),
    tx
      .select({ stage: visitStageEvents.stage, at: visitStageEvents.at, user: users.name })
      .from(visitStageEvents)
      .leftJoin(users, eq(users.id, visitStageEvents.userId))
      .where(eq(visitStageEvents.visitId, visitId))
      .orderBy(visitStageEvents.at, visitStageEvents.id),
    visit.signedBy ? tx.select({ name: users.name }).from(users).where(eq(users.id, visit.signedBy)) : Promise.resolve([]),
  ]);

  const allergySalts = new Set(patient.allergies.filter((a) => !a.nkda).map((a) => a.saltNorm));
  const medsOut = meds.map((m) => {
    const clashSalts = salts(m.salt).filter((s) => allergySalts.has(s));
    const clash = clashSalts.length > 0;
    return { ...m, clash, blocking: clash && !m.overrideReason };
  });

  const rx = rxRows[0] ?? null;
  const num = (x: string | null | undefined) => (x == null ? null : Number(x));
  const glass = rx
    ? (() => {
        const eye = (p: "re" | "le") => {
          const sph = num(rx[`${p}Sph`]);
          const cyl = num(rx[`${p}Cyl`]);
          const axis = rx[`${p}Axis`];
          const add = num(rx[`${p}Add`]);
          const auto = nearRx({ sph, cyl, axis, add });
          const override = num(rx[`${p}NearSphOverride`]);
          const near = auto ? { ...auto, sph: override ?? auto.sph, auto: override == null } : null;
          const flags = {
            sph: outOfRange("sph", sph),
            cyl: outOfRange("cyl", cyl),
            axis: outOfRange("axis", axis),
            add: outOfRange("add", add),
          };
          return { sph, cyl, axis, add, near, nearText: near ? fmtRx(near.sph, near.cyl, near.axis) : "", distText: fmtRx(sph, cyl, axis), flags };
        };
        return { id: rx.id, version: rx.version, re: eye("re"), le: eye("le"), updatedAt: rx.updatedAt };
      })()
    : null;

  const iopOut = iops.map((r) => {
    const reIop = num(r.reIop), leIop = num(r.leIop);
    return {
      ...r,
      reIop,
      leIop,
      reCorrected: reIop != null && r.reCct != null ? correctedIop(reIop, r.reCct) : null,
      leCorrected: leIop != null && r.leCct != null ? correctedIop(leIop, r.leCct) : null,
      flags: {
        reIop: outOfRange("iop", reIop),
        leIop: outOfRange("iop", leIop),
        reCct: outOfRange("cct", r.reCct),
        leCct: outOfRange("cct", r.leCct),
      },
    };
  });

  // billing summary for the overview
  const visitBills = await tx
    .select({ id: bills.id, number: bills.number, status: bills.status, netPaise: bills.netPaise, savedAt: bills.savedAt })
    .from(bills)
    .where(eq(bills.visitId, visitId))
    .orderBy(bills.id);
  const billedOrderIds = ords.length
    ? (
        await tx
          .select({ orderId: billLines.sourceOrderId, status: bills.status })
          .from(billLines)
          .innerJoin(bills, eq(bills.id, billLines.billId))
          .where(inArray(billLines.sourceOrderId, ords.map((o) => o.id)))
      )
    : [];
  const ordersOut = ords.map((o) => {
    const b = billedOrderIds.find((x) => x.orderId === o.id);
    return { ...o, billState: o.billedOnBillLineId ? "BILLED" : b ? "ON_DRAFT" : "UNBILLED" };
  });

  const advance = adviceRows[0] ? { ...adviceRows[0].advice, packageName: adviceRows[0].packageName, advisedByName: adviceRows[0].advisedByName } : null;

  const blockingAllergy = medsOut.some((m) => m.blocking);
  return {
    patient,
    visit: { ...visit, doctorName: v.doctorName, signedByName: signer[0]?.name ?? null },
    complaints: cs,
    vision: vr,
    glassRx: glass,
    iop: iopOut,
    diagnoses: dx.map((d, i) => ({ ...d, primary: i === 0 })),
    medicines: medsOut,
    orders: ordersOut,
    surgeryAdvice: advance,
    booking: bookingRows[0] ?? null,
    bills: visitBills,
    stageEvents,
    flags: { blockingAllergy, hasAllergy: allergySalts.size > 0 },
  };
}

/** Lightweight guard used by routes that need the visit's patient (e.g. allergy chips). */
export async function getVisit(visitId: number) {
  const [v] = await getDb().select().from(visits).where(eq(visits.id, visitId));
  if (!v) throw notFound("Visit");
  return v;
}

export async function assertVersion(v: Visit, expected?: number) {
  if (expected != null && expected !== v.version) throw conflict("Someone else changed this visit. Reload to see their changes.", { currentVersion: v.version });
}

