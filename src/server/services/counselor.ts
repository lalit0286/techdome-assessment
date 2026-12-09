/**
 * Counselor: dashboard, live estimate, and the surgery booking state machine
 * (PENDING · CONFIRMED · POSTPONED · CANCELLED).
 *
 * OT double-booking is prevented by the partial unique index
 * surgery_bookings_slot_uq (theatre, surgery_date, slot) WHERE status = 'CONFIRMED',
 * so two counselors confirming the same slot at the same instant get exactly one winner;
 * the loser's INSERT/UPDATE fails and is turned into a 409.
 */
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { isWorkingDay, lineNet, nextWorkingDay } from "@/lib/calc";
import { ANAESTHESIA_TYPES, BED_CATEGORIES, BED_LABEL, OPERATION_TYPES, OT_SLOTS, PAYORS, THEATRES } from "@/lib/config";
import { getDb } from "../db";
import { billLines, bills, diagnoses, packages, patients, surgeryAdvice, surgeryBookings, users, visits } from "../db/schema";
import { audit } from "../lib/audit";
import { today } from "../lib/clock";
import { conflict, notFound, unprocessable, uniqueViolation } from "../lib/errors";
import { holidayList, packagePrice } from "./masters";
import { moveStage } from "./visits";

export interface BookingForm {
  surgeonId?: number | null;
  surgeryDate?: string | null;
  theatre?: string | null;
  slot?: string | null;
  operationType?: string | null;
  anaesthesia?: string | null;
  eye?: string | null;
  bedCategory?: string | null;
  payor?: string | null;
  discountBp?: number;
  followUpDate?: string | null;
  reason?: string | null;
  version?: number;
}

export const REQUIRED_FOR_CONFIRM: [keyof BookingForm, string][] = [
  ["surgeonId", "Surgeon"],
  ["surgeryDate", "Surgery date"],
  ["theatre", "Theatre"],
  ["slot", "Slot"],
  ["operationType", "Operation type"],
  ["anaesthesia", "Anaesthesia"],
  ["eye", "Eye"],
  ["bedCategory", "Bed category"],
  ["payor", "Payor"],
];
export function missingForConfirm(f: BookingForm): string[] {
  return REQUIRED_FOR_CONFIRM.filter(([k]) => f[k] == null || f[k] === "").map(([, label]) => label);
}

/** Live estimate: package price for the bed category, discount capped at maxDiscountPct. */
export async function estimate(packageId: number, bedCategory: string, discountBp: number) {
  const { value: p } = await packagePrice(packageId);
  if (!p) throw notFound("Package");
  const rate = p.rates[bedCategory];
  if (rate == null) throw unprocessable(`No ${BED_LABEL[bedCategory] ?? bedCategory} rate for ${p.name}`);
  const r = lineNet({ ratePaise: rate, qty: 1, discountBp, maxDiscountBp: p.maxDiscountBp });
  return {
    packageId,
    packageName: p.name,
    bedCategory,
    ratePaise: rate,
    discountBp,
    maxDiscountBp: p.maxDiscountBp,
    ...r,
    byBed: Object.fromEntries(BED_CATEGORIES.map((b) => [b, p.rates[b] ?? null])),
    message: r.needsApproval ? `Discount above ${p.maxDiscountBp / 100}% needs approval — can't confirm` : null,
  };
}

export async function bookingContext(visitId: number) {
  const db = getDb();
  const [row] = await db
    .select({ visit: visits, patient: patients })
    .from(visits)
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .where(eq(visits.id, visitId));
  if (!row) throw notFound("Visit");
  const [adv] = await db
    .select({ advice: surgeryAdvice, packageName: packages.name, advisedByName: users.name })
    .from(surgeryAdvice)
    .innerJoin(packages, eq(packages.id, surgeryAdvice.packageId))
    .innerJoin(users, eq(users.id, surgeryAdvice.advisedBy))
    .where(eq(surgeryAdvice.visitId, visitId));
  if (!adv) throw unprocessable("No surgery was advised for this visit");
  const dx = await db.select().from(diagnoses).where(and(eq(diagnoses.visitId, visitId), sql`${diagnoses.deletedAt} is null`)).orderBy(diagnoses.seq);
  const [booking] = await db.select().from(surgeryBookings).where(eq(surgeryBookings.visitId, visitId));
  const { value: hol } = await holidayList();
  const t = today();
  const defaultDate = nextWorkingDay(t, hol);
  const billed = booking ? await bookingBilled(booking.id) : false;
  return {
    visit: row.visit,
    patient: row.patient,
    advice: { ...adv.advice, packageName: adv.packageName, advisedByName: adv.advisedByName },
    diagnoses: dx,
    booking: booking ?? null,
    billed,
    defaults: { surgeryDate: defaultDate, surgeonId: row.visit.doctorId, eye: adv.advice.eye, bedCategory: "GENERAL", payor: "Self", operationType: "Elective" },
    options: { theatres: THEATRES, slots: OT_SLOTS, anaesthesia: ANAESTHESIA_TYPES, operationTypes: OPERATION_TYPES, payors: PAYORS, today: t },
  };
}

async function bookingBilled(bookingId: number) {
  const r = await getDb()
    .select({ id: billLines.id })
    .from(billLines)
    .innerJoin(bills, eq(bills.id, billLines.billId))
    .where(and(eq(billLines.bookingId, bookingId), eq(bills.status, "SAVED")));
  return r.length > 0;
}

export type BookingAction = "PENDING" | "CONFIRM" | "POSTPONE" | "CANCEL";

export async function saveBooking(visitId: number, action: BookingAction, form: BookingForm, userId: number) {
  const t = today();
  const { value: hol } = await holidayList();

  // ----- validation that needs no DB lock
  if (form.surgeryDate && form.surgeryDate < t) throw unprocessable("Surgery date can't be in the past", { field: "surgeryDate" });
  if (form.theatre && !THEATRES.includes(form.theatre)) throw unprocessable("Unknown theatre");
  if (form.slot && !OT_SLOTS.includes(form.slot)) throw unprocessable("Unknown slot");
  if (form.bedCategory && !(BED_CATEGORIES as readonly string[]).includes(form.bedCategory)) throw unprocessable("Unknown bed category");
  if (form.discountBp != null && (form.discountBp < 0 || form.discountBp > 10000)) throw unprocessable("Discount must be 0–100%");

  let status: string;
  if (action === "CONFIRM") {
    const missing = missingForConfirm(form);
    if (missing.length) throw unprocessable(`Missing: ${missing.join(", ")}`, { missing });
    if (!isWorkingDay(form.surgeryDate!, hol)) throw unprocessable("Surgery date must be a working day (Mon–Sat, not a holiday)", { field: "surgeryDate" });
    status = "CONFIRMED";
  } else if (action === "PENDING") {
    if (!form.followUpDate) throw unprocessable("Pending needs a follow-up date", { missing: ["Follow-up date"] });
    if (form.followUpDate < t) throw unprocessable("Follow-up date can't be in the past");
    status = "PENDING";
  } else {
    if (!form.reason?.trim()) throw unprocessable(`${action === "POSTPONE" ? "Postpone" : "Cancel"} needs a reason`, { missing: ["Reason"] });
    status = action === "POSTPONE" ? "POSTPONED" : "CANCELLED";
  }

  try {
    return await getDb().transaction(async (tx) => {
      const [v] = await tx.select().from(visits).where(eq(visits.id, visitId)).for("update");
      if (!v) throw notFound("Visit");
      if (v.status !== "SIGNED") throw unprocessable("The doctor hasn't signed this visit yet");
      const [adv] = await tx.select().from(surgeryAdvice).where(eq(surgeryAdvice.visitId, visitId));
      if (!adv) throw unprocessable("No surgery was advised for this visit");
      const [before] = await tx.select().from(surgeryBookings).where(eq(surgeryBookings.visitId, visitId)).for("update");
      if (before) {
        if (form.version != null && form.version !== before.version) throw conflict("This booking was changed by someone else. Reload.");
        if (await bookingBilledTx(tx, before.id)) throw unprocessable("The package is already billed; the booking can't change");
      }
      if (action === "CONFIRM") {
        const est = await estimate(adv.packageId, form.bedCategory!, form.discountBp ?? 0);
        if (est.needsApproval) throw unprocessable(est.message!, { needsApproval: true });
        const [surgeon] = await tx.select().from(users).where(and(eq(users.id, form.surgeonId!), eq(users.role, "DOCTOR")));
        if (!surgeon) throw unprocessable("Surgeon must be a doctor");
      }
      const values = {
        visitId,
        patientId: v.patientId,
        adviceId: adv.id,
        packageId: adv.packageId,
        status,
        surgeonId: form.surgeonId ?? null,
        surgeryDate: form.surgeryDate ?? null,
        theatre: form.theatre ?? null,
        slot: form.slot ?? null,
        operationType: form.operationType ?? null,
        anaesthesia: form.anaesthesia ?? null,
        eye: form.eye ?? adv.eye,
        bedCategory: form.bedCategory ?? null,
        payor: form.payor ?? null,
        discountBp: form.discountBp ?? 0,
        followUpDate: status === "PENDING" ? form.followUpDate! : null,
        reason: status === "POSTPONED" || status === "CANCELLED" ? form.reason!.trim() : null,
        updatedBy: userId,
        updatedAt: new Date(),
      };
      const [after] = before
        ? await tx.update(surgeryBookings).set({ ...values, version: before.version + 1 }).where(eq(surgeryBookings.id, before.id)).returning()
        : await tx.insert(surgeryBookings).values({ ...values, createdBy: userId }).returning();
      await audit(tx, userId, "surgery_booking", after.id, `${before?.status ?? "NEW"}->${status}`, before ?? null, after);

      // Confirm (or cancel) ends counselling: the patient goes on to billing.
      if ((status === "CONFIRMED" || status === "CANCELLED") && v.stage === "COUNSELOR") {
        await moveStage(tx, v, "BILLING", userId);
      }
      return after;
    });
  } catch (e) {
    if (uniqueViolation(e) === "surgery_bookings_slot_uq") {
      throw conflict(`${form.theatre} on ${form.surgeryDate} at ${form.slot} is already booked. Pick another slot.`, { field: "slot" });
    }
    throw e;
  }
}

async function bookingBilledTx(tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0], bookingId: number) {
  const r = await tx
    .select({ id: billLines.id })
    .from(billLines)
    .innerJoin(bills, eq(bills.id, billLines.billId))
    .where(and(eq(billLines.bookingId, bookingId), eq(bills.status, "SAVED")));
  return r.length > 0;
}

export async function dashboard() {
  const db = getDb();
  const t = today();
  const todays = await db
    .select({
      visitId: visits.id,
      stage: visits.stage,
      patientId: patients.id,
      uhid: patients.uhid,
      name: sql<string>`${patients.firstName} || ' ' || ${patients.lastName}`,
      packageId: surgeryAdvice.packageId,
      packageName: packages.name,
      eye: surgeryAdvice.eye,
      priority: surgeryAdvice.priority,
      bookingId: surgeryBookings.id,
      status: surgeryBookings.status,
      bedCategory: surgeryBookings.bedCategory,
      discountBp: surgeryBookings.discountBp,
    })
    .from(surgeryAdvice)
    .innerJoin(visits, eq(visits.id, surgeryAdvice.visitId))
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .innerJoin(packages, eq(packages.id, surgeryAdvice.packageId))
    .leftJoin(surgeryBookings, eq(surgeryBookings.visitId, visits.id))
    .where(and(eq(visits.visitDate, t), eq(visits.status, "SIGNED")))
    .orderBy(asc(visits.stageEnteredAt));

  const withNet = await Promise.all(
    todays.map(async (r) => {
      if (!r.bedCategory) return { ...r, netPaise: null as number | null };
      try {
        const e = await estimate(r.packageId, r.bedCategory, r.discountBp ?? 0);
        return { ...r, netPaise: e.netPaise };
      } catch {
        return { ...r, netPaise: null };
      }
    }),
  );

  const followUps = await db
    .select({
      bookingId: surgeryBookings.id,
      visitId: surgeryBookings.visitId,
      followUpDate: surgeryBookings.followUpDate,
      name: sql<string>`${patients.firstName} || ' ' || ${patients.lastName}`,
      uhid: patients.uhid,
      packageName: packages.name,
    })
    .from(surgeryBookings)
    .innerJoin(patients, eq(patients.id, surgeryBookings.patientId))
    .innerJoin(packages, eq(packages.id, surgeryBookings.packageId))
    .where(and(eq(surgeryBookings.status, "PENDING"), lte(surgeryBookings.followUpDate, t)))
    .orderBy(asc(surgeryBookings.followUpDate));

  const ot = await db
    .select({
      bookingId: surgeryBookings.id,
      visitId: surgeryBookings.visitId,
      surgeryDate: surgeryBookings.surgeryDate,
      theatre: surgeryBookings.theatre,
      slot: surgeryBookings.slot,
      eye: surgeryBookings.eye,
      name: sql<string>`${patients.firstName} || ' ' || ${patients.lastName}`,
      uhid: patients.uhid,
      packageName: packages.name,
      surgeon: users.name,
    })
    .from(surgeryBookings)
    .innerJoin(patients, eq(patients.id, surgeryBookings.patientId))
    .innerJoin(packages, eq(packages.id, surgeryBookings.packageId))
    .leftJoin(users, eq(users.id, surgeryBookings.surgeonId))
    .where(and(eq(surgeryBookings.status, "CONFIRMED"), gte(surgeryBookings.surgeryDate, t)))
    .orderBy(asc(surgeryBookings.surgeryDate), asc(surgeryBookings.theatre), asc(surgeryBookings.slot))
    .limit(50);

  const statuses = withNet.map((r) => r.status);
  const [{ pending }] = await db.select({ pending: sql<number>`count(*)::int` }).from(surgeryBookings).where(eq(surgeryBookings.status, "PENDING"));
  return {
    today: t,
    tiles: {
      counselledToday: statuses.filter((s) => s != null).length,
      bookedToday: statuses.filter((s) => s === "CONFIRMED").length,
      pending,
      followUpsDue: followUps.length,
    },
    todays: withNet,
    followUps,
    ot,
  };
}

export async function otSlotsTaken(date: string) {
  return getDb()
    .select({ theatre: surgeryBookings.theatre, slot: surgeryBookings.slot, visitId: surgeryBookings.visitId })
    .from(surgeryBookings)
    .where(and(eq(surgeryBookings.status, "CONFIRMED"), eq(surgeryBookings.surgeryDate, date)));
}

