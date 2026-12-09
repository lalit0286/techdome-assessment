/**
 * Pure clinical and billing calculations (section 7 of the brief).
 * Shared by the server (source of truth) and the UI (instant feedback only).
 * Dates are ISO "YYYY-MM-DD" strings; money is integer paise; percentages are basis points.
 */
import { addDays, addMonths, addWeeks, addYears, differenceInCalendarDays, subDays, subMonths, subWeeks, subYears } from "date-fns";
import {
  IOP_CORRECTION_PER_UM,
  IOP_REFERENCE_CCT,
  RANGES,
  SINGLE_ROW_PAY_MODES,
  type DurationUnit,
} from "./config";

// ------------------------------------------------------------------ dates
export function toDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0); // local noon: immune to DST/offset edges
}
export function toIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** Today in the clinic's timezone, as ISO date. */
export function todayIn(tz: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Start date = today − duration (calendar units). Never in the future. */
export function startDateFromDuration(today: string, value: number, unit: DurationUnit): string {
  if (!Number.isInteger(value) || value < 0) throw new RangeError("Duration must be a whole number ≥ 0");
  const t = toDate(today);
  const d = unit === "D" ? subDays(t, value) : unit === "W" ? subWeeks(t, value) : unit === "M" ? subMonths(t, value) : subYears(t, value);
  return toIso(d);
}

/** Inverse: a start date picked by the user becomes the largest whole unit that fits exactly. */
export function durationFromStartDate(today: string, start: string): { value: number; unit: DurationUnit } {
  const days = differenceInCalendarDays(toDate(today), toDate(start));
  if (days < 0) throw new RangeError("Start date cannot be in the future");
  for (const unit of ["Y", "M", "W"] as DurationUnit[]) {
    for (let v = 1; v <= 100; v++) {
      const s = startDateFromDuration(today, v, unit);
      if (s === start) return { value: v, unit };
      if (s < start) break;
    }
  }
  return { value: days, unit: "D" };
}

/** Review date = today + n × unit. */
export function reviewDate(today: string, value: number, unit: DurationUnit): string {
  const t = toDate(today);
  const d = unit === "D" ? addDays(t, value) : unit === "W" ? addWeeks(t, value) : unit === "M" ? addMonths(t, value) : addYears(t, value);
  return toIso(d);
}

/** Next date after `from` that is Mon–Sat and not a holiday. */
export function nextWorkingDay(from: string, holidays: Iterable<string>): string {
  const hs = new Set(holidays);
  let d = addDays(toDate(from), 1);
  for (let i = 0; i < 366; i++) {
    const iso = toIso(d);
    if (d.getDay() !== 0 && !hs.has(iso)) return iso;
    d = addDays(d, 1);
  }
  throw new Error("No working day within a year");
}
export function isWorkingDay(iso: string, holidays: Iterable<string>): boolean {
  return toDate(iso).getDay() !== 0 && !new Set(holidays).has(iso);
}

export function ageFromDob(dob: string, today: string): number {
  const b = toDate(dob);
  const t = toDate(today);
  let age = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) age--;
  return age;
}
/** Age typed instead of DOB: approximate DOB = same day `age` years ago. */
export function dobFromAge(age: number, today: string): string {
  return toIso(subYears(toDate(today), age));
}

/** Indian financial year label, e.g. 2026-12-04 -> "26-27"; 2027-03-31 -> "26-27". */
export function financialYear(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}
export function formatDocNumber(series: string, fy: string, seq: number): string {
  return `${series}/${fy}/${String(seq).padStart(4, "0")}`;
}

// ------------------------------------------------------------------ refraction
/** Work in hundredths so 0.25 steps are exact integers. */
const c = (x: number) => Math.round(x * 100);
export function isQuarterStep(x: number): boolean {
  return c(x) % 25 === 0;
}
export function nearSph(distSph: number, add: number): number {
  return (c(distSph) + c(add)) / 100;
}
export interface Rx {
  sph: number | null;
  cyl: number | null;
  axis: number | null;
  add: number | null;
}
/** Near = Dist + Add (Sph only); Cyl and Axis copied. Null if not computable. */
export function nearRx(rx: Rx): { sph: number; cyl: number | null; axis: number | null } | null {
  if (rx.sph == null || rx.add == null) return null;
  return { sph: nearSph(rx.sph, rx.add), cyl: rx.cyl, axis: rx.axis };
}
export function fmtDiopter(x: number | null | undefined): string {
  if (x == null) return "";
  if (c(x) === 0) return "Plano";
  return (x > 0 ? "+" : "−") + Math.abs(x).toFixed(2);
}
export function fmtRx(sph: number | null, cyl: number | null, axis: number | null): string {
  if (sph == null) return "";
  let s = fmtDiopter(sph);
  if (cyl != null && c(cyl) !== 0) s += ` / ${fmtDiopter(cyl)} × ${axis ?? "?"}`;
  return s;
}

// ------------------------------------------------------------------ IOP
/** Corrected IOP = IOP + (545 − CCT) × 0.05, to 1 decimal. */
export function correctedIop(iop: number, cct: number): number {
  // tenths, integer maths: iop*10 + (545-cct)*0.5
  // work in half-tenths so every intermediate is an integer: 2·(10·IOP) + (545 − CCT)·(0.05·20)
  const halfTenths = Math.round(iop * 10) * 2 + (IOP_REFERENCE_CCT - cct) * Math.round(IOP_CORRECTION_PER_UM * 20);
  return Math.round(halfTenths / 2) / 10;
}

// ------------------------------------------------------------------ range flags
export type RangeKey = keyof typeof RANGES;
export function outOfRange(key: RangeKey, v: number | null | undefined): boolean {
  if (v == null || Number.isNaN(v)) return false;
  const [lo, hi] = RANGES[key];
  return v < lo || v > hi;
}

// ------------------------------------------------------------------ money
export function rupeesToPaise(r: number): number {
  return Math.round(r * 100);
}
export function fmtINR(paise: number): string {
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
}
export function pctToBp(pct: number): number {
  return Math.round(pct * 100);
}

export interface LineInput {
  ratePaise: number;
  qty: number;
  discountBp: number;
  maxDiscountBp: number;
}
export interface LineResult {
  grossPaise: number;
  discountPaise: number;
  netPaise: number;
  needsApproval: boolean;
}
/** Line net = rate × qty − discount; discount% ≤ maxDiscount%, otherwise "needs approval". */
export function lineNet(l: LineInput): LineResult {
  if (l.discountBp < 0 || l.discountBp > 10000) throw new RangeError("Discount must be 0–100%");
  const grossPaise = l.ratePaise * l.qty;
  const discountPaise = Math.round((grossPaise * l.discountBp) / 10000);
  return { grossPaise, discountPaise, netPaise: grossPaise - discountPaise, needsApproval: l.discountBp > l.maxDiscountBp };
}

export function billTotals(lines: LineInput[]) {
  let gross = 0, discount = 0, net = 0, needsApproval = false;
  for (const l of lines) {
    const r = lineNet(l);
    gross += r.grossPaise;
    discount += r.discountPaise;
    net += r.netPaise;
    needsApproval ||= r.needsApproval;
  }
  return { grossPaise: gross, discountPaise: discount, netPaise: net, needsApproval };
}

/** Adjusted = min(available advance, net bill); payable = net − adjusted. */
export function autoAdjust(availablePaise: number, netPaise: number) {
  const adjustedPaise = Math.max(0, Math.min(availablePaise, netPaise));
  return { adjustedPaise, payablePaise: netPaise - adjustedPaise, advanceLeftPaise: availablePaise - adjustedPaise };
}

export interface PayRow {
  mode: string;
  amountPaise: number;
}
/** Σ pay rows = payable exactly; at most one card/POS row; every row positive. */
export function validatePayments(rows: PayRow[], payablePaise: number): string | null {
  if (rows.some((r) => !Number.isInteger(r.amountPaise) || r.amountPaise <= 0)) return "Every payment row needs a positive amount";
  for (const m of SINGLE_ROW_PAY_MODES) {
    if (rows.filter((r) => r.mode === m).length > 1) return `Only one ${m} row is allowed`;
  }
  const sum = rows.reduce((a, r) => a + r.amountPaise, 0);
  if (sum !== payablePaise) return `Payments total ${fmtINR(sum)} must equal payable ${fmtINR(payablePaise)}`;
  return null;
}

// ------------------------------------------------------------------ text
/** De-duplication key: ignore case and all whitespace. */
export function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "");
}
/** Salt list from "Tobramycin + Dexamethasone" -> ["tobramycin","dexamethasone"]. */
export function salts(s: string): string[] {
  return s.split(/[+,/]/).map(norm).filter(Boolean);
}
