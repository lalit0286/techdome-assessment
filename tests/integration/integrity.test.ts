/**
 * Integrity probes from section 8 of the brief, run against a real Postgres.
 * Each test drives the domain services directly (the same code the API calls).
 */
import { execSync } from "node:child_process";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.APP_TODAY = "2026-12-04"; // Friday: next working day is Sat 5 Dec

const url = process.env.DATABASE_URL!;
let svc: typeof import("../helpers");

beforeAll(async () => {
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await c.end();
  execSync("npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  svc = await import("../helpers");
});

afterAll(async () => {
  const { getPool } = await import("@/server/db");
  await getPool().end();
});

describe("bill numbering", () => {
  it("10 parallel saves on 10 drafts -> 10 unique, consecutive numbers", async () => {
    const { patientId } = await svc.newPatient("Par", "Allel");
    const ids = await Promise.all(Array.from({ length: 10 }, () => svc.consultDraft(patientId, true)));
    const saved = await Promise.all(ids.map((id) => svc.billing.saveBill(id, svc.users.billing)));
    const seq = saved.map((s) => Number(s.bill.number!.split("/")[2])).sort((a, b) => a - b);
    expect(new Set(seq).size).toBe(10);
    expect(seq[9] - seq[0]).toBe(9);
  });

  it("a failed save never burns a number (no gaps)", async () => {
    const { patientId } = await svc.newPatient("Gap", "Less");
    const good = await Promise.all(Array.from({ length: 4 }, () => svc.consultDraft(patientId, true)));
    const bad = await Promise.all(Array.from({ length: 3 }, () => svc.consultDraft(patientId, false))); // no payment rows -> fails
    const results = await Promise.allSettled([...good, ...bad].map((id) => svc.billing.saveBill(id, svc.users.billing)));
    const ok = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<any>[];
    expect(ok.length).toBe(4);
    const seq = ok.map((r) => Number(r.value.bill.number.split("/")[2])).sort((a, b) => a - b);
    expect(seq[3] - seq[0]).toBe(3);
    // the next good save continues right after
    const next = await svc.billing.saveBill(await svc.consultDraft(patientId, true), svc.users.billing);
    expect(Number(next.bill.number!.split("/")[2])).toBe(seq[3] + 1);
  });

  it("a saved bill is immutable", async () => {
    const { patientId } = await svc.newPatient("Imm", "Utable");
    const id = await svc.consultDraft(patientId, true);
    await svc.billing.saveBill(id, svc.users.billing);
    await expect(svc.billing.updateDraft(id, { autoAdjust: true }, svc.users.billing)).rejects.toMatchObject({ status: 422 });
    await expect(svc.billing.saveBill(id, svc.users.billing)).rejects.toMatchObject({ status: 422 });
  });
});

describe("OT slot", () => {
  it("two counselors confirm the same theatre + slot at once -> exactly one wins", async () => {
    const a = await svc.signedWithAdvice("Slot", "One");
    const b = await svc.signedWithAdvice("Slot", "Two");
    const form = { surgeonId: svc.users.doctor, surgeryDate: "2026-12-05", theatre: "OT-2", slot: "11:00", operationType: "Elective", anaesthesia: "Topical", eye: "LE", bedCategory: "GENERAL", payor: "Self", discountBp: 0 };
    const r = await Promise.allSettled([
      svc.counselor.saveBooking(a, "CONFIRM", form, svc.users.counselor),
      svc.counselor.saveBooking(b, "CONFIRM", form, svc.users.counselor),
    ]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    const loser = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(loser.reason.status).toBe(409);
  });

  it("postponing frees the slot", async () => {
    const a = await svc.signedWithAdvice("Free", "Slot");
    const b = await svc.signedWithAdvice("Takes", "Slot");
    const form = { surgeonId: svc.users.doctor, surgeryDate: "2026-12-05", theatre: "OT-1", slot: "15:30", operationType: "Elective", anaesthesia: "Topical", eye: "LE", bedCategory: "GENERAL", payor: "Self", discountBp: 0 };
    await svc.counselor.saveBooking(a, "CONFIRM", form, svc.users.counselor);
    await expect(svc.counselor.saveBooking(a, "POSTPONE", { ...form, reason: "" }, svc.users.counselor)).rejects.toMatchObject({ status: 422 });
    await svc.counselor.saveBooking(a, "POSTPONE", { ...form, reason: "Patient travelling" }, svc.users.counselor);
    const ok = await svc.counselor.saveBooking(b, "CONFIRM", form, svc.users.counselor);
    expect(ok.status).toBe("CONFIRMED");
  });

  it("confirm needs every field, a working day, a non-past date and discount within cap", async () => {
    const v = await svc.signedWithAdvice("Rules", "Check");
    const base = { surgeonId: svc.users.doctor, surgeryDate: "2026-12-07", theatre: "OT-1", slot: "08:00", operationType: "Elective", anaesthesia: "Topical", eye: "LE", bedCategory: "PRIVATE", payor: "Self", discountBp: 1000 };
    await expect(svc.counselor.saveBooking(v, "CONFIRM", { ...base, anaesthesia: null }, svc.users.counselor)).rejects.toMatchObject({ details: { missing: ["Anaesthesia"] } });
    await expect(svc.counselor.saveBooking(v, "CONFIRM", { ...base, surgeryDate: "2026-12-03" }, svc.users.counselor)).rejects.toMatchObject({ status: 422 });
    await expect(svc.counselor.saveBooking(v, "CONFIRM", { ...base, surgeryDate: "2026-12-06" }, svc.users.counselor)).rejects.toMatchObject({ status: 422 }); // Sunday
    await expect(svc.counselor.saveBooking(v, "CONFIRM", { ...base, discountBp: 1500 }, svc.users.counselor)).rejects.toMatchObject({ details: { needsApproval: true } });
    await expect(svc.counselor.saveBooking(v, "PENDING", { ...base }, svc.users.counselor)).rejects.toMatchObject({ status: 422 });
    const ok = await svc.counselor.saveBooking(v, "CONFIRM", base, svc.users.counselor);
    expect(ok.status).toBe("CONFIRMED");
    const est = await svc.counselor.estimate(ok.packageId, "PRIVATE", 1000);
    expect(est.netPaise).toBe(4320000);
  });
});

describe("sign-lock and allergy", () => {
  it("allergy clash blocks signing; override with reason unblocks; signed visit rejects writes", async () => {
    const { patientId, visitId } = await svc.newPatient("Allergic", "Patient");
    await svc.patients.addAllergy(patientId, { salt: "Moxifloxacin" }, svc.users.optom);
    await svc.clinical.sendToDoctor(visitId, svc.users.optom);
    const moxi = await svc.medicine("Moxifloxacin + Dexamethasone eye drops"); // combination: still caught by salt
    const m = await svc.clinical.addMedicine(visitId, { medicineId: moxi, eye: "LE" }, svc.users.doctor);
    expect(m.blocking).toBe(true);
    await expect(svc.clinical.signVisit(visitId, svc.users.doctor)).rejects.toMatchObject({ status: 422 });
    await svc.clinical.updateMedicine(visitId, m.id, { overrideReason: "Tolerated before under supervision" }, svc.users.doctor);
    const signed = await svc.clinical.signVisit(visitId, svc.users.doctor);
    expect(signed.status).toBe("SIGNED");
    expect(signed.stage).toBe("BILLING"); // no surgery advised
    const cipro = await svc.medicine("Ciprofloxacin 0.3% eye drops");
    await expect(svc.clinical.addMedicine(visitId, { medicineId: cipro, eye: "LE" }, svc.users.doctor)).rejects.toMatchObject({ status: 422 });
    await expect(svc.clinical.saveGlassRx(visitId, { reSph: -1 }, svc.users.optom)).rejects.toMatchObject({ status: 422 });
  });

  it("eye is required for eye-related items and dropped for others", async () => {
    const { visitId } = await svc.newPatient("Eye", "Rule");
    const myopia = (await svc.masters.searchMaster("diagnoses", "myopia")).value[0] as any;
    await expect(svc.clinical.addDiagnosis(visitId, { diagnosisId: myopia.id }, svc.users.doctor)).rejects.toMatchObject({ status: 422 });
    const htn = (await svc.masters.searchMaster("diagnoses", "hypertension")).value[0] as any;
    const d = await svc.clinical.addDiagnosis(visitId, { diagnosisId: htn.id, eye: "RE" }, svc.users.doctor);
    expect(d.eye).toBeNull();
  });
});

describe("billing integrity", () => {
  it("an investigation can be pulled into one bill only; price snapshot survives a rate change", async () => {
    const { patientId, visitId } = await svc.newPatient("Order", "Once");
    await svc.clinical.sendToDoctor(visitId, svc.users.optom);
    const oct = (await svc.masters.searchMaster("services", "OCT Retina")).value[0] as any;
    await svc.clinical.addOrder(visitId, { serviceId: oct.id, eye: "BE" }, svc.users.doctor);
    await svc.clinical.signVisit(visitId, svc.users.doctor);
    const a = await svc.billing.createBill({ patientId, visitId }, svc.users.billing);
    const b = await svc.billing.createBill({ patientId, visitId }, svc.users.billing);
    const [ra, rb] = await Promise.all([svc.billing.getInvestigations(a.id, svc.users.billing), svc.billing.getInvestigations(b.id, svc.users.billing).catch((e) => e)]);
    const pulled = [ra.added, rb.added ?? 0].reduce((x, y) => x + y, 0);
    expect(pulled).toBe(1);
    const winner = ra.added ? a.id : b.id;
    await svc.billing.updateDraft(winner, { payments: [{ mode: "CASH", amountPaise: 250000 }] }, svc.users.billing);
    await svc.billing.saveBill(winner, svc.users.billing);
    // rate change: new drafts use it, the saved bill keeps its snapshot
    await svc.masters.saveRateGrid([{ serviceId: oct.id, maxDiscountPctBp: 1000, rates: { GENERAL: 270000 } }], svc.users.admin);
    const saved = await svc.billing.getBill(winner);
    expect(saved.lines[0].ratePaise).toBe(250000);
    const c = await svc.billing.createBill({ patientId, visitId }, svc.users.billing);
    const draft = await svc.billing.updateDraft(c.id, { lines: [{ kind: "SERVICE", serviceId: oct.id, eye: "BE" }] }, svc.users.billing);
    expect(draft.lines[0].ratePaise).toBe(270000);
    await svc.masters.saveRateGrid([{ serviceId: oct.id, maxDiscountPctBp: 1000, rates: { GENERAL: 250000 } }], svc.users.admin);
  });

  it("advance is never over-used, even by two concurrent saves", async () => {
    const { patientId } = await svc.newPatient("Advance", "Race");
    await svc.billing.createAdvance({ patientId, amountPaise: 60000, payType: "CASH" }, svc.users.billing);
    // two drafts each previewing the full ₹500 consult against a ₹600 advance
    const ids = await Promise.all([0, 1].map(async () => {
      const id = await svc.consultDraft(patientId, false);
      await svc.billing.updateDraft(id, { autoAdjust: true }, svc.users.billing);
      return id;
    }));
    const r = await Promise.allSettled(ids.map((id) => svc.billing.saveBill(id, svc.users.billing)));
    // the first save takes ₹500; the second finds only ₹100, so its payable (₹400) needs a pay row: rejected, not overdrawn
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    const acc = await svc.billing.patientAccount(patientId);
    expect(acc.availablePaise).toBe(10000);
    expect(acc.receipts[0].status).toBe("PARTIALLY_USED");
  });
});

describe("visits", () => {
  it("creating a visit is idempotent under concurrency", async () => {
    const p = await svc.patients.registerPatient({ firstName: "Idem", lastName: "Potent", gender: "F", age: 40, mobile: "9111111111" }, svc.users.fo);
    const rs = await Promise.all(Array.from({ length: 5 }, () => svc.visits.createVisit(p.id, svc.users.doctor, svc.users.fo)));
    expect(new Set(rs.map((r) => r.visit.id)).size).toBe(1);
    expect(rs.filter((r) => r.created).length).toBe(1);
  });

  it("duplicate patient is warned (same mobile + first name)", async () => {
    await svc.patients.registerPatient({ firstName: "Dup", lastName: "One", gender: "M", age: 30, mobile: "9222222222" }, svc.users.fo);
    await expect(svc.patients.registerPatient({ firstName: " dup ", lastName: "Two", gender: "M", age: 31, mobile: "9222222222" }, svc.users.fo)).rejects.toMatchObject({ status: 409 });
  });

  it("master duplicates are blocked ignoring case and spaces", async () => {
    await expect(
      svc.masters.createService({ code: " o c t ", name: "Another", department: "X", category: "Y", type: "ALL", eyeRelated: false, rateEditable: false, active: true }, svc.users.admin),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("master cache: second read hits, a write invalidates at once", async () => {
    const a = await svc.masters.searchMaster("complaints", "itch");
    const b = await svc.masters.searchMaster("complaints", "itch");
    expect(a.hit).toBe(false);
    expect(b.hit).toBe(true);
    await svc.masters.addClinicalMaster("complaints", { name: "Itchy lids" }, svc.users.admin);
    const c = await svc.masters.searchMaster("complaints", "itch");
    expect(c.hit).toBe(false);
    expect((c.value as any[]).map((x) => x.name)).toContain("Itchy lids");
  });
});


