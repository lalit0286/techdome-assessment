/**
 * Billing: advance receipts and OPD bills.
 *
 *  DRAFT  — no number. Lines are priced from the current rate list (via the cache) and stored
 *           on the line as a snapshot (name, rate, max discount). Editable.
 *  SAVED  — one transaction: lock the bill, re-validate, consume advance (FIFO, row-locked),
 *           check pay rows, take the next number from series_counters (row lock held until
 *           commit => concurrent saves serialise; a rollback also rolls back the counter => no gaps),
 *           mark orders billed. Lines are never touched again.
 */
import { and, asc, desc, eq, gt, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { autoAdjust, billTotals, financialYear, formatDocNumber, lineNet, validatePayments } from "@/lib/calc";
import { ADVANCE_SERIES, BED_CATEGORIES, BED_LABEL, BILL_SERIES, PAY_MODES } from "@/lib/config";
import { getDb, type Tx } from "../db";
import {
  advanceReceipts,
  billLines,
  billPayments,
  bills,
  orders,
  packages,
  patients,
  receiptAdjustments,
  surgeryBookings,
  users,
  visits,
} from "../db/schema";
import { audit } from "../lib/audit";
import { today } from "../lib/clock";
import { conflict, notFound, unprocessable, uniqueViolation } from "../lib/errors";
import { packagePrice, serviceRate } from "./masters";
import { nextCounter } from "./patients";
import { moveStage } from "./visits";

// ------------------------------------------------------------------ advance receipts
export function receiptStatus(r: { amountPaise: number; availablePaise: number }) {
  return r.availablePaise === r.amountPaise ? "AVAILABLE" : r.availablePaise === 0 ? "USED" : "PARTIALLY_USED";
}

export async function createAdvance(input: { patientId: number; amountPaise: number; payType: string }, userId: number) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw unprocessable("Amount must be more than zero");
  if (!(PAY_MODES as readonly string[]).includes(input.payType)) throw unprocessable("Unknown pay type");
  return getDb().transaction(async (tx) => {
    const [p] = await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, input.patientId));
    if (!p) throw notFound("Patient");
    const fy = financialYear(today());
    const seq = await nextCounter(tx, ADVANCE_SERIES, fy);
    const [r] = await tx
      .insert(advanceReceipts)
      .values({
        number: formatDocNumber(ADVANCE_SERIES, fy, seq),
        patientId: input.patientId,
        amountPaise: input.amountPaise,
        availablePaise: input.amountPaise,
        payType: input.payType,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    await audit(tx, userId, "advance_receipt", r.id, "CREATE", null, r);
    return { ...r, status: receiptStatus(r) };
  });
}

export async function patientAccount(patientId: number) {
  const db = getDb();
  const receipts = await db.select().from(advanceReceipts).where(eq(advanceReceipts.patientId, patientId)).orderBy(asc(advanceReceipts.id));
  const billRows = await db.select().from(bills).where(eq(bills.patientId, patientId)).orderBy(desc(bills.id));
  return {
    receipts: receipts.map((r) => ({ ...r, status: receiptStatus(r) })),
    availablePaise: receipts.reduce((a, r) => a + r.availablePaise, 0),
    bills: billRows,
  };
}

// ------------------------------------------------------------------ bills
export async function createBill(input: { patientId: number; visitId?: number | null; doctorId?: number | null; bedCategory?: string }, userId: number) {
  const db = getDb();
  const [p] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, input.patientId));
  if (!p) throw notFound("Patient");
  let visitId = input.visitId ?? null;
  let doctorId = input.doctorId ?? null;
  if (!visitId) {
    const [v] = await db.select().from(visits).where(and(eq(visits.patientId, input.patientId), eq(visits.visitDate, today())));
    if (v) visitId = v.id;
  }
  if (visitId) {
    const [v] = await db.select().from(visits).where(eq(visits.id, visitId));
    if (!v || v.patientId !== input.patientId) throw unprocessable("Visit does not belong to this patient");
    doctorId ??= v.doctorId;
  }
  const bed = input.bedCategory ?? "GENERAL";
  if (!(BED_CATEGORIES as readonly string[]).includes(bed)) throw unprocessable("Unknown bed category");
  return db.transaction(async (tx) => {
    const [b] = await tx
      .insert(bills)
      .values({ patientId: input.patientId, visitId, doctorId, bedCategory: bed, status: "DRAFT", createdBy: userId, updatedBy: userId })
      .returning();
    await audit(tx, userId, "bill", b.id, "CREATE_DRAFT", null, b);
    return b;
  });
}

export async function getBill(billId: number) {
  const db = getDb();
  const [row] = await db
    .select({ bill: bills, patient: patients, doctorName: users.name })
    .from(bills)
    .innerJoin(patients, eq(patients.id, bills.patientId))
    .leftJoin(users, eq(users.id, bills.doctorId))
    .where(eq(bills.id, billId));
  if (!row) throw notFound("Bill");
  const lines = await db.select().from(billLines).where(eq(billLines.billId, billId)).orderBy(asc(billLines.id));
  const payments = await db.select().from(billPayments).where(eq(billPayments.billId, billId)).orderBy(asc(billPayments.id));
  const adjustments = await db
    .select({ id: receiptAdjustments.id, amountPaise: receiptAdjustments.amountPaise, receiptNumber: advanceReceipts.number })
    .from(receiptAdjustments)
    .innerJoin(advanceReceipts, eq(advanceReceipts.id, receiptAdjustments.receiptId))
    .where(eq(receiptAdjustments.billId, billId));
  const receipts = await db.select().from(advanceReceipts).where(eq(advanceReceipts.patientId, row.bill.patientId)).orderBy(asc(advanceReceipts.id));
  const depositedPaise = receipts.reduce((a, r) => a + r.amountPaise, 0);
  const availablePaise = receipts.reduce((a, r) => a + r.availablePaise, 0);
  const b = row.bill;
  const lineOut = lines.map((l) => ({ ...l, needsApproval: l.discountBp > l.maxDiscountBp }));
  const needsApproval = lineOut.some((l) => l.needsApproval);
  // For a draft show the preview; for a saved bill show what was actually adjusted.
  const preview = b.status === "DRAFT" ? autoAdjust(b.autoAdjust ? availablePaise : 0, b.netPaise) : null;
  return {
    bill: { ...b, doctorName: row.doctorName },
    patient: row.patient,
    lines: lineOut,
    payments,
    adjustments,
    needsApproval,
    advance: {
      depositedPaise,
      availablePaise,
      adjustedPaise: preview ? preview.adjustedPaise : b.adjustedPaise,
      payablePaise: preview ? preview.payablePaise : b.payablePaise,
      leftAfterPaise: preview ? preview.advanceLeftPaise : availablePaise,
    },
  };
}

async function lockDraft(tx: Tx, billId: number) {
  const [b] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
  if (!b) throw notFound("Bill");
  if (b.status !== "DRAFT") throw unprocessable("A saved bill is immutable");
  return b;
}

async function patientAvailable(tx: Tx, patientId: number) {
  const [r] = await tx
    .select({ s: sql<number>`coalesce(sum(${advanceReceipts.availablePaise}),0)::int` })
    .from(advanceReceipts)
    .where(eq(advanceReceipts.patientId, patientId));
  return r.s;
}

async function recomputeTotals(tx: Tx, bill: typeof bills.$inferSelect, userId: number) {
  const lines = await tx.select().from(billLines).where(eq(billLines.billId, bill.id));
  const t = billTotals(lines.map((l) => ({ ratePaise: l.ratePaise, qty: l.qty, discountBp: l.discountBp, maxDiscountBp: l.maxDiscountBp })));
  const avail = bill.autoAdjust ? await patientAvailable(tx, bill.patientId) : 0;
  const adj = autoAdjust(avail, t.netPaise);
  const [after] = await tx
    .update(bills)
    .set({
      grossPaise: t.grossPaise,
      discountPaise: t.discountPaise,
      netPaise: t.netPaise,
      adjustedPaise: adj.adjustedPaise, // preview only while DRAFT; re-done under lock at save
      payablePaise: adj.payablePaise,
      version: bill.version + 1,
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(eq(bills.id, bill.id))
    .returning();
  return after;
}

interface PricedLine {
  kind: "SERVICE" | "ORDER" | "PACKAGE";
  itemKey: string;
  serviceId: number | null;
  packageId: number | null;
  sourceOrderId: number | null;
  bookingId: number | null;
  name: string;
  eye: string | null;
  ratePaise: number;
  qty: number;
  discountBp: number;
  maxDiscountBp: number;
}

async function priceService(serviceId: number, bed: string) {
  const { value: s } = await serviceRate(serviceId, bed);
  if (!s) throw notFound("Service");
  if (s.ratePaise == null) throw unprocessable(`${s.name} has no ${BED_LABEL[bed] ?? bed} rate in the rate list`);
  return s;
}
async function pricePackage(packageId: number, bed: string) {
  const { value: p } = await packagePrice(packageId);
  if (!p) throw notFound("Package");
  const rate = p.rates[bed];
  if (rate == null) throw unprocessable(`${p.name} has no ${BED_LABEL[bed] ?? bed} rate`);
  return { ...p, ratePaise: rate };
}

/** Fields a re-priced ORDER / PACKAGE line keeps from its existing row. */
function carry(l: typeof billLines.$inferSelect) {
  return { itemKey: l.itemKey, serviceId: l.serviceId, packageId: l.packageId, sourceOrderId: l.sourceOrderId, bookingId: l.bookingId, name: l.name, eye: l.eye };
}

function finish(l: PricedLine) {
  const r = lineNet(l);
  return { ...l, discountPaise: r.discountPaise, netPaise: r.netPaise };
}

export interface DraftLineInput {
  id?: number;
  kind: "SERVICE" | "ORDER" | "PACKAGE";
  serviceId?: number | null;
  sourceOrderId?: number | null;
  bookingId?: number | null;
  eye?: string | null;
  qty?: number;
  discountBp?: number;
}

/**
 * Replace a draft's header, lines and pay rows. Prices come from today's rate list for the
 * bill's bed category; Save freezes them (it never re-prices).
 */
export async function updateDraft(
  billId: number,
  input: { bedCategory?: string; autoAdjust?: boolean; lines?: DraftLineInput[]; payments?: { mode: string; amountPaise: number; reference?: string | null }[]; version?: number },
  userId: number,
) {
  try {
    await getDb().transaction(async (tx) => {
      const before = await lockDraft(tx, billId);
      if (input.version != null && input.version !== before.version) throw conflict("This draft was changed elsewhere. Reload.");
      const bed = input.bedCategory ?? before.bedCategory;
      if (!(BED_CATEGORIES as readonly string[]).includes(bed)) throw unprocessable("Unknown bed category");
      const existing = await tx.select().from(billLines).where(eq(billLines.billId, billId));

      if (input.lines) {
        const priced: PricedLine[] = [];
        for (const l of input.lines) {
          const qty = l.qty ?? 1;
          const discountBp = l.discountBp ?? 0;
          if (!Number.isInteger(qty) || qty < 1) throw unprocessable("Quantity must be ≥ 1");
          if (discountBp < 0 || discountBp > 10000) throw unprocessable("Discount must be 0–100%");
          if (l.kind === "SERVICE") {
            const s = await priceService(l.serviceId!, bed);
            if (s.eyeRelated && !l.eye) throw unprocessable(`${s.name} is eye-related: choose RE, LE or BE`);
            priced.push({ kind: "SERVICE", itemKey: `S:${s.serviceId}`, serviceId: s.serviceId, packageId: null, sourceOrderId: null, bookingId: null, name: s.name, eye: s.eyeRelated ? l.eye! : null, ratePaise: s.ratePaise!, qty, discountBp, maxDiscountBp: s.maxDiscountBp });
          } else if (l.kind === "ORDER") {
            const prev = existing.find((e) => e.sourceOrderId === l.sourceOrderId);
            if (!prev) throw unprocessable("Use Get Investigations to add ordered investigations");
            const s = await priceService(prev.serviceId!, bed);
            priced.push({ ...carry(prev), kind: "ORDER", ratePaise: s.ratePaise!, maxDiscountBp: s.maxDiscountBp, qty, discountBp });
          } else {
            const prev = existing.find((e) => e.bookingId === l.bookingId);
            if (!prev) throw unprocessable("Use Package to add the booked package");
            const p = await pricePackage(prev.packageId!, bed);
            priced.push({ ...carry(prev), kind: "PACKAGE", name: `${p.name} (${BED_LABEL[bed]})`, ratePaise: p.ratePaise, maxDiscountBp: p.maxDiscountBp, qty: 1, discountBp });
          }
        }
        const keys = new Set<string>();
        for (const p of priced) {
          if (keys.has(p.itemKey)) throw conflict(`${p.name} is already on this bill`);
          keys.add(p.itemKey);
        }
        await tx.delete(billLines).where(eq(billLines.billId, billId));
        if (priced.length) await tx.insert(billLines).values(priced.map((p) => ({ billId, ...finish(p) })));
      }

      if (input.payments) {
        for (const p of input.payments) if (!(PAY_MODES as readonly string[]).includes(p.mode)) throw unprocessable("Unknown pay mode");
        if (input.payments.filter((p) => p.mode === "CARD").length > 1) throw unprocessable("Only one CARD row is allowed");
        await tx.delete(billPayments).where(eq(billPayments.billId, billId));
        const rows = input.payments.filter((p) => p.amountPaise > 0);
        if (rows.length) await tx.insert(billPayments).values(rows.map((p) => ({ billId, mode: p.mode, amountPaise: p.amountPaise, reference: p.reference ?? null })));
      }

      const [b] = await tx
        .update(bills)
        .set({ bedCategory: bed, autoAdjust: input.autoAdjust ?? before.autoAdjust })
        .where(eq(bills.id, billId))
        .returning();
      const after = await recomputeTotals(tx, b, userId);
      await audit(tx, userId, "bill", billId, "UPDATE_DRAFT", before, after);
    });
  } catch (e) {
    const u = uniqueViolation(e);
    if (u === "bill_lines_item_uq") throw conflict("That item is already on this bill");
    if (u === "bill_lines_source_order_uq") throw conflict("That investigation is already on another bill");
    throw e;
  }
  return getBill(billId);
}

/** Pull the visit's un-billed investigation orders onto the draft. Each order can only ever sit on one bill line. */
export async function getInvestigations(billId: number, userId: number) {
  try {
    const added = await getDb().transaction(async (tx) => {
      const b = await lockDraft(tx, billId);
      if (!b.visitId) throw unprocessable("This bill isn't linked to a visit");
      const onAnyBill = tx.select({ id: billLines.sourceOrderId }).from(billLines).where(sql`${billLines.sourceOrderId} is not null`);
      const pending = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.visitId, b.visitId), isNull(orders.deletedAt), isNull(orders.billedOnBillLineId), notInArray(orders.id, onAnyBill)))
        .for("update");
      if (!pending.length) return 0;
      const existing = await tx.select({ itemKey: billLines.itemKey }).from(billLines).where(eq(billLines.billId, billId));
      const keys = new Set(existing.map((e) => e.itemKey));
      let n = 0;
      for (const o of pending) {
        const key = `S:${o.serviceId}`;
        if (keys.has(key)) throw conflict(`${o.name} is already on this bill as a service line`);
        const s = await priceService(o.serviceId, b.bedCategory);
        await tx.insert(billLines).values({
          billId,
          ...finish({ kind: "ORDER", itemKey: key, serviceId: o.serviceId, packageId: null, sourceOrderId: o.id, bookingId: null, name: s.name, eye: o.eye, ratePaise: s.ratePaise!, qty: 1, discountBp: 0, maxDiscountBp: s.maxDiscountBp }),
        });
        n++;
      }
      await recomputeTotals(tx, b, userId);
      await audit(tx, userId, "bill", billId, "GET_INVESTIGATIONS", null, { orders: pending.map((o) => o.id) });
      return n;
    });
    return { added, message: added ? null : "Nothing to pull: every investigation for this visit is already billed", ...(await getBill(billId)) };
  } catch (e) {
    if (uniqueViolation(e) === "bill_lines_source_order_uq") throw conflict("That investigation was just pulled into another bill");
    throw e;
  }
}

/** Pull the confirmed booking's package (with the counselor's discount) onto the draft. */
export async function addPackage(billId: number, userId: number) {
  try {
    await getDb().transaction(async (tx) => {
      const b = await lockDraft(tx, billId);
      if (!b.visitId) throw unprocessable("This bill isn't linked to a visit");
      const [bk] = await tx.select().from(surgeryBookings).where(and(eq(surgeryBookings.visitId, b.visitId), eq(surgeryBookings.status, "CONFIRMED")));
      if (!bk) throw unprocessable("No confirmed surgery booking for this visit");
      const [onBill] = await tx.select({ billId: billLines.billId }).from(billLines).where(eq(billLines.bookingId, bk.id));
      if (onBill) throw conflict(onBill.billId === billId ? "The package is already on this bill" : "The package is already on another bill");
      // A bill has one bed category: take the booking's.
      const bed = bk.bedCategory!;
      if (bed !== b.bedCategory) {
        await tx.update(bills).set({ bedCategory: bed }).where(eq(bills.id, billId));
        const lines = await tx.select().from(billLines).where(eq(billLines.billId, billId));
        for (const l of lines) {
          const s = await priceService(l.serviceId!, bed);
          const r = lineNet({ ratePaise: s.ratePaise!, qty: l.qty, discountBp: l.discountBp, maxDiscountBp: s.maxDiscountBp });
          await tx.update(billLines).set({ ratePaise: s.ratePaise!, maxDiscountBp: s.maxDiscountBp, discountPaise: r.discountPaise, netPaise: r.netPaise }).where(eq(billLines.id, l.id));
        }
      }
      const p = await pricePackage(bk.packageId, bed);
      const [pk] = await tx.select().from(packages).where(eq(packages.id, bk.packageId));
      await tx.insert(billLines).values({
        billId,
        ...finish({ kind: "PACKAGE", itemKey: `P:${pk.id}`, serviceId: null, packageId: pk.id, sourceOrderId: null, bookingId: bk.id, name: `${p.name} (${BED_LABEL[bed]})`, eye: bk.eye, ratePaise: p.ratePaise, qty: 1, discountBp: bk.discountBp, maxDiscountBp: p.maxDiscountBp }),
      });
      const [fresh] = await tx.select().from(bills).where(eq(bills.id, billId));
      await recomputeTotals(tx, fresh, userId);
      await audit(tx, userId, "bill", billId, "ADD_PACKAGE", null, { bookingId: bk.id });
    });
  } catch (e) {
    const u = uniqueViolation(e);
    if (u === "bill_lines_booking_uq") throw conflict("The package is already on another bill");
    if (u === "bill_lines_item_uq") throw conflict("The package is already on this bill");
    throw e;
  }
  return getBill(billId);
}

/** Save: assign the next number in the series, inside one transaction. */
export async function saveBill(billId: number, userId: number) {
  const result = await getDb().transaction(async (tx) => {
    const b = await lockDraft(tx, billId);
    const lines = await tx.select().from(billLines).where(eq(billLines.billId, billId));
    if (!lines.length) throw unprocessable("Add at least one line before saving");
    const totals = billTotals(lines.map((l) => ({ ratePaise: l.ratePaise, qty: l.qty, discountBp: l.discountBp, maxDiscountBp: l.maxDiscountBp })));
    if (totals.needsApproval) throw unprocessable("A line's discount is above its limit: the bill stays a draft pending approval", { needsApproval: true });
    // eye rule re-checked at save
    for (const l of lines) if (l.kind !== "PACKAGE" && l.serviceId) {
      const { value: s } = await serviceRate(l.serviceId, b.bedCategory);
      if (s?.eyeRelated && !l.eye) throw unprocessable(`${l.name} needs an eye`);
    }

    // Consume advance under row locks (FIFO), only up to the bill amount.
    let adjusted = 0;
    if (b.autoAdjust && totals.netPaise > 0) {
      const receipts = await tx
        .select()
        .from(advanceReceipts)
        .where(and(eq(advanceReceipts.patientId, b.patientId), gt(advanceReceipts.availablePaise, 0)))
        .orderBy(asc(advanceReceipts.id))
        .for("update");
      let remaining = totals.netPaise;
      for (const r of receipts) {
        if (remaining === 0) break;
        const take = Math.min(r.availablePaise, remaining);
        await tx.update(advanceReceipts).set({ availablePaise: r.availablePaise - take, updatedBy: userId, updatedAt: new Date() }).where(eq(advanceReceipts.id, r.id));
        await tx.insert(receiptAdjustments).values({ receiptId: r.id, billId, amountPaise: take });
        remaining -= take;
        adjusted += take;
      }
    }
    const payable = totals.netPaise - adjusted;
    const payments = await tx.select().from(billPayments).where(eq(billPayments.billId, billId));
    const payErr = validatePayments(payments, payable);
    if (payErr) throw unprocessable(payErr, { payablePaise: payable });

    // Orders still un-billed? (an order could not be on another bill: unique index)
    const orderIds = lines.filter((l) => l.sourceOrderId).map((l) => l.sourceOrderId!);
    if (orderIds.length) {
      const billed = await tx.select({ id: orders.id }).from(orders).where(and(inArray(orders.id, orderIds), sql`${orders.billedOnBillLineId} is not null`));
      if (billed.length) throw conflict("An investigation on this bill is already billed");
    }

    // Number last: keeps the counter row lock as short as possible.
    const fy = financialYear(today());
    const seq = await nextCounter(tx, BILL_SERIES, fy);
    const number = formatDocNumber(BILL_SERIES, fy, seq);
    const [after] = await tx
      .update(bills)
      .set({
        status: "SAVED",
        number,
        grossPaise: totals.grossPaise,
        discountPaise: totals.discountPaise,
        netPaise: totals.netPaise,
        adjustedPaise: adjusted,
        payablePaise: payable,
        savedAt: new Date(),
        savedBy: userId,
        version: b.version + 1,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(bills.id, billId))
      .returning();
    for (const l of lines) if (l.sourceOrderId) await tx.update(orders).set({ billedOnBillLineId: l.id }).where(eq(orders.id, l.sourceOrderId));
    await audit(tx, userId, "bill", billId, "SAVE", b, { ...after, lines, payments });

    // Final bill for the visit -> DONE (nothing left to bill: no un-billed orders, booking package billed).
    if (b.visitId) {
      const [v] = await tx.select().from(visits).where(eq(visits.id, b.visitId)).for("update");
      if (v && v.stage === "BILLING") {
        const [{ n: openOrders }] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(orders)
          .where(and(eq(orders.visitId, v.id), isNull(orders.deletedAt), isNull(orders.billedOnBillLineId)));
        const [bk] = await tx.select().from(surgeryBookings).where(and(eq(surgeryBookings.visitId, v.id), eq(surgeryBookings.status, "CONFIRMED")));
        let packageOpen = false;
        if (bk) {
          const [l] = await tx
            .select({ id: billLines.id })
            .from(billLines)
            .innerJoin(bills, eq(bills.id, billLines.billId))
            .where(and(eq(billLines.bookingId, bk.id), ne(bills.status, "DRAFT")));
          packageOpen = !l;
        }
        if (openOrders === 0 && !packageOpen) await moveStage(tx, v, "DONE", userId);
      }
    }
    return after;
  });
  return { ...(await getBill(billId)), saved: result.number };
}

export async function deleteDraft(billId: number, userId: number) {
  await getDb().transaction(async (tx) => {
    const b = await lockDraft(tx, billId);
    await tx.delete(billLines).where(eq(billLines.billId, billId));
    await tx.delete(billPayments).where(eq(billPayments.billId, billId));
    await tx.delete(bills).where(eq(bills.id, billId));
    await audit(tx, userId, "bill", billId, "DELETE_DRAFT", b, null);
  });
}

export async function billingWorklist() {
  const db = getDb();
  const t = today();
  return db
    .select({
      visitId: visits.id,
      stage: visits.stage,
      patientId: patients.id,
      uhid: patients.uhid,
      name: sql<string>`${patients.firstName} || ' ' || ${patients.lastName}`,
      stageEnteredAt: visits.stageEnteredAt,
    })
    .from(visits)
    .innerJoin(patients, eq(patients.id, visits.patientId))
    .where(and(eq(visits.visitDate, t), inArray(visits.stage, ["BILLING", "DONE"])))
    .orderBy(asc(visits.stageEnteredAt));
}
