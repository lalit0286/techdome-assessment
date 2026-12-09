import { describe, expect, it } from "vitest";
import {
  ageFromDob,
  autoAdjust,
  billTotals,
  correctedIop,
  durationFromStartDate,
  financialYear,
  fmtRx,
  formatDocNumber,
  isQuarterStep,
  lineNet,
  nearRx,
  nextWorkingDay,
  norm,
  outOfRange,
  reviewDate,
  salts,
  startDateFromDuration,
  validatePayments,
} from "@/lib/calc";

describe("Near Rx", () => {
  it("Near Sph = Dist Sph + Add; Cyl and Axis copied (brief worked example)", () => {
    const re = nearRx({ sph: -2, cyl: -0.5, axis: 180, add: 2 })!;
    expect(re).toEqual({ sph: 0, cyl: -0.5, axis: 180 });
    expect(fmtRx(re.sph, re.cyl, re.axis)).toBe("Plano / −0.50 × 180");
    const le = nearRx({ sph: 1.5, cyl: -0.75, axis: 90, add: 2 })!;
    expect(fmtRx(le.sph, le.cyl, le.axis)).toBe("+3.50 / −0.75 × 90");
  });
  it("is null without Sph or Add", () => {
    expect(nearRx({ sph: null, cyl: null, axis: null, add: 2 })).toBeNull();
    expect(nearRx({ sph: -1, cyl: null, axis: null, add: null })).toBeNull();
  });
  it("0.25 steps are exact (no float drift)", () => {
    expect(nearRx({ sph: -0.75, cyl: null, axis: null, add: 0.25 })!.sph).toBe(-0.5);
    expect(isQuarterStep(1.25)).toBe(true);
    expect(isQuarterStep(1.3)).toBe(false);
  });
});

describe("Corrected IOP", () => {
  it("IOP + (545 − CCT) × 0.05, 1 decimal (brief worked example)", () => {
    expect(correctedIop(18, 585)).toBe(16.0);
    expect(correctedIop(22, 505)).toBe(24.0);
  });
  it("rounds to one decimal", () => {
    expect(correctedIop(15, 540)).toBe(15.3); // 15 + 0.25 -> 15.25 -> 15.3
    expect(correctedIop(17.5, 551)).toBe(17.2); // 17.5 - 0.3
  });
});

describe("Duration ↔ start date", () => {
  it("start = today − duration in calendar units", () => {
    expect(startDateFromDuration("2026-12-04", 6, "M")).toBe("2026-06-04");
    expect(startDateFromDuration("2026-12-04", 2, "W")).toBe("2026-11-20");
    expect(startDateFromDuration("2026-12-04", 3, "D")).toBe("2026-12-01");
    expect(startDateFromDuration("2026-12-04", 1, "Y")).toBe("2025-12-04");
  });
  it("month-end clamps (31 Mar − 1 M = 28/29 Feb)", () => {
    expect(startDateFromDuration("2027-03-31", 1, "M")).toBe("2027-02-28");
  });
  it("start date → largest whole unit", () => {
    expect(durationFromStartDate("2026-12-04", "2026-06-04")).toEqual({ value: 6, unit: "M" });
    expect(durationFromStartDate("2026-12-04", "2026-11-20")).toEqual({ value: 2, unit: "W" });
    expect(durationFromStartDate("2026-12-04", "2026-12-01")).toEqual({ value: 3, unit: "D" });
    expect(durationFromStartDate("2026-12-04", "2025-12-04")).toEqual({ value: 1, unit: "Y" });
  });
  it("never in the future", () => {
    expect(() => durationFromStartDate("2026-12-04", "2026-12-05")).toThrow();
    expect(() => startDateFromDuration("2026-12-04", -1, "D")).toThrow();
  });
});

describe("Review date and next working day", () => {
  it("review = today + n × unit (default 1 W)", () => {
    expect(reviewDate("2026-12-04", 1, "W")).toBe("2026-12-11");
    expect(reviewDate("2026-12-04", 1, "M")).toBe("2027-01-04");
  });
  const holidays = ["2026-12-25"];
  it("Fri 4 Dec 2026 -> Sat 5 Dec 2026", () => expect(nextWorkingDay("2026-12-04", holidays)).toBe("2026-12-05"));
  it("Sat skips Sunday -> Mon", () => expect(nextWorkingDay("2026-12-05", holidays)).toBe("2026-12-07"));
  it("Thu 24 Dec -> Sat 26 Dec (25th is a holiday)", () => expect(nextWorkingDay("2026-12-24", holidays)).toBe("2026-12-26"));
});

describe("Estimate & discount cap", () => {
  it("MICS Private 10% (max 10%) = 43,200; 15% needs approval", () => {
    expect(lineNet({ ratePaise: 4800000, qty: 1, discountBp: 1000, maxDiscountBp: 1000 })).toEqual({
      grossPaise: 4800000,
      discountPaise: 480000,
      netPaise: 4320000,
      needsApproval: false,
    });
    expect(lineNet({ ratePaise: 4800000, qty: 1, discountBp: 1500, maxDiscountBp: 1000 }).needsApproval).toBe(true);
  });
  it("bill totals add lines in integer paise", () => {
    const t = billTotals([
      { ratePaise: 50000, qty: 1, discountBp: 0, maxDiscountBp: 1000 },
      { ratePaise: 250000, qty: 1, discountBp: 0, maxDiscountBp: 1000 },
    ]);
    expect(t.netPaise).toBe(300000);
  });
  it("rejects discounts outside 0–100%", () => {
    expect(() => lineNet({ ratePaise: 100, qty: 1, discountBp: 10001, maxDiscountBp: 0 })).toThrow();
  });
});

describe("Auto-adjust advance", () => {
  it("bill 3,000 with 10,000 advance -> adjusted 3,000, payable 0, left 7,000", () => {
    expect(autoAdjust(1000000, 300000)).toEqual({ adjustedPaise: 300000, payablePaise: 0, advanceLeftPaise: 700000 });
  });
  it("only up to the bill amount; remainder stays", () => {
    expect(autoAdjust(700000, 4320000)).toEqual({ adjustedPaise: 700000, payablePaise: 3620000, advanceLeftPaise: 0 });
  });
  it("no advance -> nothing adjusted", () => expect(autoAdjust(0, 500)).toEqual({ adjustedPaise: 0, payablePaise: 500, advanceLeftPaise: 0 }));
});

describe("Pay-mode sum", () => {
  it("must equal payable exactly", () => {
    expect(validatePayments([{ mode: "CASH", amountPaise: 2000000 }, { mode: "UPI", amountPaise: 1600000 }], 3620000)).toMatch(/must equal/);
    expect(validatePayments([{ mode: "CASH", amountPaise: 2000000 }, { mode: "UPI", amountPaise: 1620000 }], 3620000)).toBeNull();
  });
  it("at most one card/POS row", () => {
    expect(validatePayments([{ mode: "CARD", amountPaise: 1 }, { mode: "CARD", amountPaise: 1 }], 2)).toMatch(/one CARD/);
  });
  it("zero payable needs no rows", () => expect(validatePayments([], 0)).toBeNull());
});

describe("Numbering & misc", () => {
  it("financial year Apr–Mar", () => {
    expect(financialYear("2026-04-01")).toBe("26-27");
    expect(financialYear("2027-03-31")).toBe("26-27");
    expect(financialYear("2026-03-31")).toBe("25-26");
  });
  it("formats OP/26-27/0001", () => expect(formatDocNumber("OP", "26-27", 1)).toBe("OP/26-27/0001"));
  it("age from DOB", () => expect(ageFromDob("1968-03-14", "2026-12-04")).toBe(58));
  it("dedupe key ignores case and spaces", () => expect(norm(" OCT  Retina ")).toBe(norm("oct retina")));
  it("salt split", () => expect(salts("Tobramycin + Dexamethasone")).toEqual(["tobramycin", "dexamethasone"]));
  it("flag-don't-block ranges", () => {
    expect(outOfRange("sph", 35)).toBe(true);
    expect(outOfRange("axis", 180)).toBe(false);
    expect(outOfRange("cct", 250)).toBe(true);
  });
});
