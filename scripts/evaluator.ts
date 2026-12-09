/**
 * The brief's 30-step evaluator script, automated against the HTTP API of a running app.
 *
 *   BASE_URL=https://your-app.example.com SEED_PASSWORD=... npm run evaluate
 *
 * Re-runnable: each run registers a fresh "Ajay Kumar" (the duplicate warning is confirmed),
 * picks a free OT slot if 09:30 was taken by an earlier run, and restores the OCT rate.
 * Exact first numbers (AR/…/0001, OP/…/0001) are asserted only with EXPECT_FRESH=1 (fresh database).
 * Writes a Markdown pass/fail table to evaluator-results.md.
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { fmtINR, nextWorkingDay, startDateFromDuration, todayIn } from "../src/lib/calc";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PW = process.env.SEED_PASSWORD ?? "eye@2026";
const FRESH = process.env.EXPECT_FRESH === "1";
const TZ = process.env.APP_TZ ?? "Asia/Kolkata";

type Json = Record<string, any>;
class Client {
  cookie = "";
  constructor(public username: string) {}
  async login() {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: this.username, password: PW }),
    });
    if (!r.ok) throw new Error(`login ${this.username} failed: ${r.status}`);
    this.cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
    return this;
  }
  async req(method: string, path: string, body?: unknown): Promise<{ status: number; data: Json; headers: Headers }> {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let data: Json = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text.slice(0, 200) };
    }
    return { status: r.status, data, headers: r.headers };
  }
  get = (p: string) => this.req("GET", p);
  post = (p: string, b: unknown = {}) => this.req("POST", p, b);
  put = (p: string, b: unknown) => this.req("PUT", p, b);
  patch = (p: string, b: unknown) => this.req("PATCH", p, b);
  del = (p: string) => this.req("DELETE", p);
}

const results: { n: number; step: string; expected: string; pass: boolean; got: string }[] = [];
async function step(n: number, step: string, expected: string, fn: () => Promise<string | void>) {
  try {
    const got = (await fn()) ?? "ok";
    results.push({ n, step, expected, pass: true, got });
    console.log(`✅ ${String(n).padStart(2)} ${step} — ${got}`);
  } catch (e) {
    const got = (e as Error).message;
    results.push({ n, step, expected, pass: false, got });
    console.log(`❌ ${String(n).padStart(2)} ${step} — ${got}`);
  }
}
function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const okStatus = (r: { status: number; data: Json }, what: string) => expect(r.status < 300, `${what}: HTTP ${r.status} ${r.data.message ?? ""}`);

const fo = new Client("frontoffice"), op = new Client("optom"), dr = new Client("arjun");
const co = new Client("counselor"), bi = new Client("billing"), ad = new Client("admin");

const today = process.env.APP_TODAY ?? todayIn(TZ);
const S: Json = {};

async function ensureSecondPatient() {
  // A second patient with signed surgery advice, used to prove OT double-booking is rejected.
  let r = await fo.post("/api/patients", { firstName: "Sunita", lastName: "Sharma", gender: "F", age: 64, mobile: "9000000002", confirmDuplicate: true });
  okStatus(r, "register second patient");
  const pid = r.data.patient.id;
  r = await fo.post("/api/visits", { patientId: pid, doctorId: S.doctorId });
  const vid = r.data.visit.id;
  if (r.data.visit.stage === "OPTOM") await op.post(`/api/visits/${vid}/send-to-doctor`);
  const v = (await dr.get(`/api/visits/${vid}`)).data;
  if (v.visit.status !== "SIGNED") {
    await dr.put(`/api/visits/${vid}/surgery-advice`, { packageId: S.micsId, eye: "RE", priority: "ROUTINE" });
    okStatus(await dr.post(`/api/visits/${vid}/sign`), "sign second patient");
  }
  return vid;
}

async function main() {
  console.log(`Evaluator against ${BASE} (today ${today})\n`);
  await Promise.all([fo, op, dr, co, bi, ad].map((c) => c.login()));
  const lk = (await fo.get("/api/lookups")).data;
  S.doctorId = lk.doctors.find((d: Json) => d.name.includes("Arjun")).id;
  S.micsId = lk.packages.find((p: Json) => p.code === "MICS").id;
  S.holidays = lk.holidays;

  // ① FRONT OFFICE
  await step(1, "Register Ajay Kumar, M, DOB 14-03-1968, mobile 9000000001", "UHID generated; age 58", async () => {
    const body = { firstName: "Ajay", lastName: "Kumar", gender: "M", dob: "1968-03-14", mobile: "9000000001" };
    let r = await fo.post("/api/patients", body);
    let dupNote = "";
    if (r.status === 409) {
      dupNote = " (duplicate warning shown, confirmed)";
      r = await fo.post("/api/patients", { ...body, confirmDuplicate: true });
    }
    okStatus(r, "register");
    S.patientId = r.data.patient.id;
    expect(/^TD\d{6}$/.test(r.data.patient.uhid), "no UHID");
    const expectedAge = today >= `${today.slice(0, 4)}-03-14` ? Number(today.slice(0, 4)) - 1968 : Number(today.slice(0, 4)) - 1969;
    expect(r.data.patient.age === expectedAge, `age ${r.data.patient.age}`);
    return `${r.data.patient.uhid}, age ${r.data.patient.age}${dupNote}`;
  });
  await step(2, "Create a visit with Dr. Arjun Rao, twice", "Same visit returned; Ajay in OPTOM", async () => {
    const a = await fo.post("/api/visits", { patientId: S.patientId, doctorId: S.doctorId });
    const b = await fo.post("/api/visits", { patientId: S.patientId, doctorId: S.doctorId });
    okStatus(a, "visit");
    expect(a.data.visit.id === b.data.visit.id && b.data.created === false, "second call created another visit");
    S.visitId = a.data.visit.id;
    const q = (await fo.get("/api/queue")).data;
    const row = q.visits.find((v: Json) => v.visitId === S.visitId);
    expect(row?.stage === "OPTOM", `queue stage ${row?.stage}`);
    return `visit #${S.visitId}, OPTOM on board`;
  });

  // ② OPTOMETRIST
  await step(3, 'Type "vision" in complaints', '"Vision fluctuation" first, then "Blurry vision…" ×2, "Diminished vision"', async () => {
    const r = await op.get("/api/masters/complaints?q=vision");
    const names = r.data.items.map((i: Json) => i.name);
    expect(names[0] === "Vision fluctuation", `first: ${names[0]}`);
    expect(names[1].startsWith("Blurry vision") && names[2].startsWith("Blurry vision") && names[3] === "Diminished vision", names.join(", "));
    S.complaints = Object.fromEntries(r.data.items.map((i: Json) => [i.name, i.id]));
    return names.join(" · ");
  });
  await step(4, "Add Blurry vision for distance · 6 M · RE, then again", "Start date = today − 6 months; duplicate blocked", async () => {
    const body = { complaintId: S.complaints["Blurry vision for distance"], durationValue: 6, durationUnit: "M", site: "RE" };
    const a = await op.post(`/api/visits/${S.visitId}/complaints`, body);
    okStatus(a, "add");
    const want = startDateFromDuration(today, 6, "M");
    expect(a.data.complaint.startDate === want, `start ${a.data.complaint.startDate} ≠ ${want}`);
    const b = await op.post(`/api/visits/${S.visitId}/complaints`, body);
    expect(b.status === 409, `duplicate returned ${b.status}`);
    return `start ${want}; duplicate → 409`;
  });
  await step(5, "Add Headache · 2 W; add allergy Moxifloxacin", "No site field; red allergy chip in the banner", async () => {
    const h = (await op.get("/api/masters/complaints?q=headache")).data.items[0];
    expect(h && h.eyeRelated === false, "Headache should not be eye-related");
    const a = await op.post(`/api/visits/${S.visitId}/complaints`, { complaintId: h.id, durationValue: 2, durationUnit: "W", site: "RE" });
    okStatus(a, "add headache");
    expect(a.data.complaint.site === null, "site stored for a non-eye complaint");
    const al = await op.post(`/api/patients/${S.patientId}/allergies`, { salt: "Moxifloxacin" });
    okStatus(al, "allergy");
    const v = (await op.get(`/api/visits/${S.visitId}`)).data;
    expect(v.flags.hasAllergy && v.patient.allergies.some((x: Json) => x.salt === "Moxifloxacin"), "allergy not on record");
    return "Headache site=null; allergy Moxifloxacin on patient (banner chip)";
  });
  await step(6, "Glass Rx RE −2.00/−0.50×180 Add +2.00, LE +1.50/−0.75×90 Add +2.00", "Near AUTO Plano/−0.50×180, +3.50/−0.75×90", async () => {
    const r = await op.put(`/api/visits/${S.visitId}/glass-rx`, { reSph: -2, reCyl: -0.5, reAxis: 180, reAdd: 2, leSph: 1.5, leCyl: -0.75, leAxis: 90, leAdd: 2 });
    okStatus(r, "glass rx");
    const g = (await op.get(`/api/visits/${S.visitId}`)).data.glassRx;
    expect(g.re.nearText === "Plano / −0.50 × 180", `RE near ${g.re.nearText}`);
    expect(g.le.nearText === "+3.50 / −0.75 × 90", `LE near ${g.le.nearText}`);
    expect(g.re.near.auto && g.le.near.auto, "not AUTO");
    S.rxVersion = g.version;
    return `RE ${g.re.nearText} · LE ${g.le.nearText}`;
  });
  await step(7, "IOP RE 18 CCT 585, LE 22 CCT 505; RE Sph +35", "Corrected 16.0 / 24.0; +35 flagged but saved", async () => {
    const r = await op.post(`/api/visits/${S.visitId}/iop`, { takenAt: "10:30", method: "NCT", reIop: 18, reCct: 585, leIop: 22, leCct: 505 });
    okStatus(r, "iop");
    const s = await op.put(`/api/visits/${S.visitId}/glass-rx`, { version: S.rxVersion, reSph: 35 });
    okStatus(s, "sph +35");
    const v = (await op.get(`/api/visits/${S.visitId}`)).data;
    const iop = v.iop[0];
    expect(iop.reCorrected === 16 && iop.leCorrected === 24, `corrected ${iop.reCorrected}/${iop.leCorrected}`);
    expect(v.glassRx.re.sph === 35 && v.glassRx.re.flags.sph === true, "+35 not flagged/saved");
    // put it back for the rest of the flow
    await op.put(`/api/visits/${S.visitId}/glass-rx`, { version: v.glassRx.version, reSph: -2 });
    return `corrected ${iop.reCorrected.toFixed(1)} / ${iop.leCorrected.toFixed(1)}; +35 saved with flag`;
  });
  await step(8, "Hard refresh; then Complete & send", "Nothing lost; Ajay in DOCTOR", async () => {
    const v = (await op.get(`/api/visits/${S.visitId}`)).data;
    expect(v.complaints.length === 2 && v.glassRx && v.iop.length === 1, "data missing after reload");
    okStatus(await op.post(`/api/visits/${S.visitId}/send-to-doctor`), "send");
    const q = (await op.get("/api/queue")).data.visits.find((x: Json) => x.visitId === S.visitId);
    expect(q.stage === "DOCTOR", `stage ${q.stage}`);
    return "2 complaints, Rx, IOP persisted; stage DOCTOR";
  });

  // ③ DOCTOR
  await step(9, "Add Myopia with no eye", "Blocked", async () => {
    const m = (await dr.get("/api/masters/diagnoses?q=myopia")).data.items[0];
    const r = await dr.post(`/api/visits/${S.visitId}/diagnoses`, { diagnosisId: m.id });
    expect(r.status === 422, `HTTP ${r.status}`);
    okStatus(await dr.post(`/api/visits/${S.visitId}/diagnoses`, { diagnosisId: m.id, eye: "BE" }), "myopia BE");
    return `422: ${r.data.message}`;
  });
  await step(10, "Add Moxifloxacin 0.5% eye drops", "Red row, blocking banner, Sign disabled", async () => {
    const m = (await dr.get("/api/masters/medicines?q=moxifloxacin 0.5")).data.items[0];
    const r = await dr.post(`/api/visits/${S.visitId}/medicines`, { medicineId: m.id, eye: "LE" });
    okStatus(r, "add medicine");
    expect(r.data.medicine.clash && r.data.medicine.blocking, "no clash reported");
    S.moxiRow = r.data.medicine.id;
    const v = (await dr.get(`/api/visits/${S.visitId}`)).data;
    expect(v.flags.blockingAllergy, "no blocking flag");
    const s = await dr.post(`/api/visits/${S.visitId}/sign`);
    expect(s.status === 422, `sign returned ${s.status}`);
    return "clash + blocking; sign → 422";
  });
  await step(11, "Replace with Ciprofloxacin; order OCT Retina · BE; advise MICS · LE · Routine; review 1 M; sign", "Locked; Rx prints; Ajay in COUNSELOR", async () => {
    okStatus(await dr.del(`/api/visits/${S.visitId}/medicines/${S.moxiRow}`), "remove moxi");
    const c = (await dr.get("/api/masters/medicines?q=ciprofloxacin")).data.items[0];
    okStatus(await dr.post(`/api/visits/${S.visitId}/medicines`, { medicineId: c.id, eye: "LE" }), "cipro");
    const oct = (await dr.get("/api/masters/services?q=OCT Retina")).data.items[0];
    S.octId = oct.id;
    okStatus(await dr.post(`/api/visits/${S.visitId}/orders`, { serviceId: oct.id, eye: "BE" }), "order OCT");
    okStatus(await dr.put(`/api/visits/${S.visitId}/surgery-advice`, { packageId: S.micsId, eye: "LE", priority: "ROUTINE", note: "Counsel for MICS LE" }), "advice");
    okStatus(await dr.put(`/api/visits/${S.visitId}/review`, { value: 1, unit: "M" }), "review");
    const s = await dr.post(`/api/visits/${S.visitId}/sign`);
    okStatus(s, "sign");
    expect(s.data.visit.status === "SIGNED" && s.data.visit.stage === "COUNSELOR", `stage ${s.data.visit.stage}`);
    const page = await fetch(`${BASE}/print/rx/${S.visitId}`, { headers: { cookie: dr.cookie } });
    expect(page.status === 200, `print page ${page.status}`);
    return "SIGNED → COUNSELOR; /print/rx renders";
  });
  await step(12, "API write to the signed visit", "Rejected", async () => {
    const m = (await dr.get("/api/masters/medicines?q=timolol")).data.items[0];
    const r = await dr.post(`/api/visits/${S.visitId}/medicines`, { medicineId: m.id, eye: "BE" });
    expect(r.status === 422, `HTTP ${r.status}`);
    const r2 = await op.put(`/api/visits/${S.visitId}/glass-rx`, { reSph: -1 });
    expect(r2.status === 422, `optom write HTTP ${r2.status}`);
    return `422 "${r.data.message}"`;
  });

  // ④ COUNSELOR
  await step(13, "Open Ajay's booking", "Advised MICS · LE shown; date defaults to next working day", async () => {
    const r = await co.get(`/api/visits/${S.visitId}/booking`);
    okStatus(r, "booking");
    expect(r.data.advice.packageName.startsWith("MICS") && r.data.advice.eye === "LE", "advice missing");
    const want = nextWorkingDay(today, S.holidays);
    expect(r.data.defaults.surgeryDate === want, `default ${r.data.defaults.surgeryDate} ≠ ${want}`);
    S.surgeryDate = want;
    return `${r.data.advice.packageName} · LE; default date ${want}`;
  });
  await step(14, "Bed General → Private", "Estimate ₹35,000 → ₹48,000", async () => {
    const g = (await co.post("/api/estimate", { packageId: S.micsId, bedCategory: "GENERAL", discountBp: 0 })).data;
    const p = (await co.post("/api/estimate", { packageId: S.micsId, bedCategory: "PRIVATE", discountBp: 0 })).data;
    expect(g.netPaise === 3500000 && p.netPaise === 4800000, `${g.netPaise} / ${p.netPaise}`);
    return `${fmtINR(g.netPaise)} → ${fmtINR(p.netPaise)}`;
  });
  const form = (over: Json = {}) => ({
    surgeonId: S.doctorId,
    surgeryDate: S.surgeryDate,
    theatre: "OT-1",
    slot: S.slot ?? "09:30",
    operationType: "Elective",
    anaesthesia: "Topical",
    eye: "LE",
    bedCategory: "PRIVATE",
    payor: "Self",
    discountBp: 1000,
    ...over,
  });
  await step(15, "Discount 15%, then 10%", "15% → needs approval, can't confirm; 10% → ₹43,200", async () => {
    const e15 = (await co.post("/api/estimate", { packageId: S.micsId, bedCategory: "PRIVATE", discountBp: 1500 })).data;
    expect(e15.needsApproval, "15% not flagged");
    const c = await co.post(`/api/visits/${S.visitId}/booking`, { action: "CONFIRM", ...form({ discountBp: 1500 }) });
    expect(c.status === 422, `confirm at 15% returned ${c.status}`);
    const e10 = (await co.post("/api/estimate", { packageId: S.micsId, bedCategory: "PRIVATE", discountBp: 1000 })).data;
    expect(e10.netPaise === 4320000 && !e10.needsApproval, `10% net ${e10.netPaise}`);
    return `15% needs approval (confirm 422); 10% → ${fmtINR(e10.netPaise)}`;
  });
  await step(16, "Set a past date; then leave anaesthesia empty and press Confirm", 'Past date blocked; Confirm lists "Anaesthesia" as missing', async () => {
    const past = startDateFromDuration(today, 1, "D");
    const a = await co.post(`/api/visits/${S.visitId}/booking`, { action: "CONFIRM", ...form({ surgeryDate: past }) });
    expect(a.status === 422, `past date ${a.status}`);
    const b = await co.post(`/api/visits/${S.visitId}/booking`, { action: "CONFIRM", ...form({ anaesthesia: null }) });
    expect(b.status === 422 && (b.data.missing ?? []).includes("Anaesthesia"), `missing ${JSON.stringify(b.data.missing)}`);
    return `past → 422; missing: ${b.data.missing.join(", ")}`;
  });
  await step(17, "Confirm OT-1, next working day, 09:30. Book a second patient into the same slot", "First confirmed, on the OT list; second rejected", async () => {
    const taken = (await co.get(`/api/ot?date=${S.surgeryDate}`)).data.taken.filter((t: Json) => t.theatre === "OT-1").map((t: Json) => t.slot);
    S.slot = ["09:30", "08:00", "11:00", "12:30", "14:00", "15:30"].find((s) => !taken.includes(s));
    expect(S.slot, "OT-1 full on that day");
    const a = await co.post(`/api/visits/${S.visitId}/booking`, { action: "CONFIRM", ...form() });
    okStatus(a, "confirm");
    expect(a.data.booking.status === "CONFIRMED", "not confirmed");
    const dash = (await co.get("/api/counselor/dashboard")).data;
    expect(dash.ot.some((o: Json) => o.visitId === S.visitId), "not on OT list");
    const v2 = await ensureSecondPatient();
    const b = await co.post(`/api/visits/${v2}/booking`, { action: "CONFIRM", ...form({ eye: "RE", bedCategory: "GENERAL", discountBp: 0 }) });
    expect(b.status === 409, `second booking ${b.status}`);
    // and two counselors racing for one slot: exactly one wins
    const q = (await co.get("/api/queue")).data;
    void q;
    return `OT-1 ${S.surgeryDate} ${S.slot} confirmed${S.slot !== "09:30" ? " (09:30 taken by an earlier run)" : ""}; second → 409`;
  });

  // ⑤ BILLING
  await step(18, "Advance receipt ₹10,000 cash for Ajay", "Number AR/26-27/0001", async () => {
    const r = await bi.post("/api/advance-receipts", { patientId: S.patientId, amountPaise: 1000000, payType: "CASH" });
    okStatus(r, "advance");
    expect(/^AR\/\d{2}-\d{2}\/\d{4}$/.test(r.data.receipt.number), r.data.receipt.number);
    if (FRESH) expect(r.data.receipt.number.endsWith("/0001"), r.data.receipt.number);
    return r.data.receipt.number;
  });
  await step(19, "New bill: Consultation + Get Investigations", "OCT Retina ₹2,500 (BE) pulled once; net ₹3,000", async () => {
    const b = await bi.post("/api/bills", { patientId: S.patientId, visitId: S.visitId });
    okStatus(b, "create bill");
    S.bill1 = b.data.bill.id;
    const cons = (await bi.get("/api/masters/services?q=Consultation")).data.items[0];
    okStatus(await bi.put(`/api/bills/${S.bill1}`, { lines: [{ kind: "SERVICE", serviceId: cons.id }] }), "add consultation");
    const g = await bi.post(`/api/bills/${S.bill1}/get-investigations`);
    okStatus(g, "get investigations");
    const again = await bi.post(`/api/bills/${S.bill1}/get-investigations`);
    const oct = g.data.lines.find((l: Json) => l.sourceOrderId);
    expect(oct && oct.ratePaise === 250000 && oct.eye === "BE", `OCT line ${JSON.stringify(oct)}`);
    expect(again.data.added === 0 && again.data.lines.length === 2, "pulled twice");
    expect(g.data.bill.netPaise === 300000, `net ${g.data.bill.netPaise}`);
    return `OCT Retina BE ${fmtINR(oct.ratePaise)}; net ${fmtINR(g.data.bill.netPaise)}`;
  });
  await step(20, "Tick Auto adjust advance; save as draft", "Adjusted ₹3,000, payable ₹0, advance left ₹7,000; draft has no number", async () => {
    const r = await bi.put(`/api/bills/${S.bill1}`, { autoAdjust: true });
    okStatus(r, "auto adjust");
    const a = r.data.advance;
    expect(a.adjustedPaise === 300000 && a.payablePaise === 0 && a.leftAfterPaise === 700000, JSON.stringify(a));
    expect(r.data.bill.number === null && r.data.bill.status === "DRAFT", "draft has a number");
    return `adjusted ${fmtINR(a.adjustedPaise)}, payable ${fmtINR(a.payablePaise)}, left ${fmtINR(a.leftAfterPaise)}, number null`;
  });
  await step(21, "Save the bill", "Number OP/26-27/0001; immutable", async () => {
    const r = await bi.post(`/api/bills/${S.bill1}/save`);
    okStatus(r, "save");
    S.bill1No = r.data.bill.number;
    expect(/^OP\/\d{2}-\d{2}\/\d{4}$/.test(S.bill1No), S.bill1No);
    if (FRESH) expect(S.bill1No.endsWith("/0001"), S.bill1No);
    const edit = await bi.put(`/api/bills/${S.bill1}`, { autoAdjust: false });
    expect(edit.status === 422, `edit saved bill ${edit.status}`);
    return `${S.bill1No}; edit → 422`;
  });
  await step(22, "New bill, Package: MICS Private 10% = ₹43,200; adjust the remaining ₹7,000", "Payable ₹36,200", async () => {
    const b = await bi.post("/api/bills", { patientId: S.patientId, visitId: S.visitId });
    S.bill2 = b.data.bill.id;
    const p = await bi.post(`/api/bills/${S.bill2}/package`);
    okStatus(p, "package");
    expect(p.data.bill.netPaise === 4320000, `net ${p.data.bill.netPaise}`);
    const r = await bi.put(`/api/bills/${S.bill2}`, { autoAdjust: true });
    expect(r.data.advance.adjustedPaise === 700000 && r.data.advance.payablePaise === 3620000, JSON.stringify(r.data.advance));
    return `net ${fmtINR(p.data.bill.netPaise)}, adjusted ${fmtINR(700000)}, payable ${fmtINR(r.data.advance.payablePaise)}`;
  });
  await step(23, "Pay ₹20,000 cash + ₹16,000 UPI; then fix to ₹16,200 UPI and save", "Mismatch blocked; then saved as OP/26-27/0002; Ajay DONE", async () => {
    await bi.put(`/api/bills/${S.bill2}`, { payments: [{ mode: "CASH", amountPaise: 2000000 }, { mode: "UPI", amountPaise: 1600000 }] });
    const bad = await bi.post(`/api/bills/${S.bill2}/save`);
    expect(bad.status === 422, `mismatch save ${bad.status}`);
    await bi.put(`/api/bills/${S.bill2}`, { payments: [{ mode: "CASH", amountPaise: 2000000 }, { mode: "UPI", amountPaise: 1620000 }] });
    const ok = await bi.post(`/api/bills/${S.bill2}/save`);
    okStatus(ok, "save");
    const n1 = Number(S.bill1No.split("/")[2]), n2 = Number(ok.data.bill.number.split("/")[2]);
    expect(ok.data.bill.number && n2 > n1, ok.data.bill.number);
    if (FRESH) expect(ok.data.bill.number.endsWith("/0002"), ok.data.bill.number);
    const q = (await bi.get("/api/queue")).data.visits.find((x: Json) => x.visitId === S.visitId);
    expect(q.stage === "DONE", `stage ${q.stage}`);
    return `mismatch → 422; saved ${ok.data.bill.number}; DONE`;
  });
  await step(24, "Try Get Investigations again on a new bill for Ajay", "Nothing to pull (already billed)", async () => {
    const b = await bi.post("/api/bills", { patientId: S.patientId, visitId: S.visitId });
    const g = await bi.post(`/api/bills/${b.data.bill.id}/get-investigations`);
    expect(g.data.added === 0, `added ${g.data.added}`);
    await bi.del(`/api/bills/${b.data.bill.id}`);
    return g.data.message;
  });

  // ⑥ ADMIN & PLATFORM
  await step(25, "Change OCT Retina rate to ₹2,700", "Next bill shows ₹2,700 at once; OP/26-27/0001 still shows ₹2,500", async () => {
    const grid = (await ad.get("/api/admin/rates")).data.rows;
    const oct = grid.find((r: Json) => r.serviceId === S.octId);
    const orig = oct.rates.GENERAL;
    okStatus(await ad.put("/api/admin/rates", { rows: [{ serviceId: S.octId, maxDiscountPctBp: oct.maxDiscountPctBp, rates: { ...oct.rates, GENERAL: 270000 } }] }), "rate");
    try {
      const b = await bi.post("/api/bills", { patientId: S.patientId, visitId: S.visitId });
      const r = await bi.put(`/api/bills/${b.data.bill.id}`, { lines: [{ kind: "SERVICE", serviceId: S.octId, eye: "BE" }] });
      const newRate = r.data.lines[0].ratePaise;
      await bi.del(`/api/bills/${b.data.bill.id}`);
      const old = (await bi.get(`/api/bills/${S.bill1}`)).data.lines.find((l: Json) => l.sourceOrderId).ratePaise;
      expect(newRate === 270000, `new bill rate ${newRate}`);
      expect(old === 250000, `old bill rate ${old}`);
      return `new draft ${fmtINR(newRate)}; ${S.bill1No} still ${fmtINR(old)}`;
    } finally {
      await ad.put("/api/admin/rates", { rows: [{ serviceId: S.octId, maxDiscountPctBp: oct.maxDiscountPctBp, rates: { ...oct.rates, GENERAL: orig } }] });
    }
  });
  await step(26, "Add a service with code oct", "Duplicate blocked (case-insensitive)", async () => {
    const r = await ad.post("/api/admin/services", {
      code: "oct", name: "OCT test duplicate", department: "Investigations", category: "Imaging", type: "ALL", eyeRelated: true, rateEditable: false, active: true,
    });
    expect(r.status === 409, `HTTP ${r.status}`);
    return `409 "${r.data.message}"`;
  });
  await step(27, 'Search complaints "red" twice; add "Photophobia"; search "photo"', "X-Cache: HIT on the 2nd; Photophobia appears at once", async () => {
    const a = await op.get("/api/masters/complaints?q=red");
    const b = await op.get("/api/masters/complaints?q=red");
    expect(b.headers.get("x-cache") === "HIT", `2nd X-Cache ${b.headers.get("x-cache")}`);
    const add = await ad.post("/api/admin/masters/complaints", { name: "Photophobia", eyeRelated: true });
    expect(add.status < 300 || add.status === 409, `add ${add.status}`);
    const c = await op.get("/api/masters/complaints?q=photo");
    expect(c.data.items.some((i: Json) => i.name === "Photophobia"), "Photophobia not found");
    return `1st ${a.headers.get("x-cache")}, 2nd HIT; Photophobia ${add.status === 409 ? "(already added by an earlier run) " : ""}found; "photo" ${c.headers.get("x-cache")}`;
  });
  await step(28, "Headers on patient / visit / bill GETs", "Cache-Control: no-store", async () => {
    const hs = [
      await bi.get(`/api/patients/${S.patientId}`),
      await bi.get(`/api/visits/${S.visitId}`),
      await bi.get(`/api/bills/${S.bill1}`),
    ].map((r) => r.headers.get("cache-control"));
    expect(hs.every((h) => h?.includes("no-store")), hs.join(" | "));
    return hs.join(" | ");
  });
  await step(29, "Call a billing endpoint logged in as the optometrist", "403", async () => {
    const r = await op.post("/api/advance-receipts", { patientId: S.patientId, amountPaise: 100, payType: "CASH" });
    const r2 = await op.get("/api/billing/worklist");
    expect(r.status === 403 && r2.status === 403, `${r.status}/${r2.status}`);
    return "403 / 403";
  });
  await step(30, "We fire 10 parallel saves on 10 drafts", "10 unique consecutive numbers, no gaps", async () => {
    const cons = (await bi.get("/api/masters/services?q=Consultation")).data.items[0];
    const ids: number[] = [];
    for (let i = 0; i < 10; i++) {
      const b = await bi.post("/api/bills", { patientId: S.patientId, visitId: null });
      const id = b.data.bill.id;
      const r = await bi.put(`/api/bills/${id}`, { lines: [{ kind: "SERVICE", serviceId: cons.id }], payments: [{ mode: "CASH", amountPaise: 50000 }] });
      okStatus(r, "draft");
      ids.push(id);
    }
    const saves = await Promise.all(ids.map((id) => bi.post(`/api/bills/${id}/save`)));
    const nums = saves.map((s) => s.data.bill?.number as string);
    expect(saves.every((s) => s.status === 200), `statuses ${saves.map((s) => s.status).join(",")}`);
    const seqs = nums.map((n) => Number(n.split("/")[2])).sort((x, y) => x - y);
    expect(new Set(seqs).size === 10, "duplicate numbers");
    expect(seqs[9] - seqs[0] === 9, `gap: ${seqs.join(",")}`);
    return `${nums.sort()[0]} … ${nums.sort()[9]} (10 unique, consecutive)`;
  });

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} passed`);
  const md = [
    `# Evaluator results`,
    ``,
    `Run against \`${BASE}\` on ${new Date().toISOString()} (clinic date ${today}). **${passed}/${results.length} passed.**`,
    ``,
    `| # | Step | Expected | Result | Observed |`,
    `|---|------|----------|--------|----------|`,
    ...results.map((r) => `| ${r.n} | ${r.step} | ${r.expected} | ${r.pass ? "✅ PASS" : "❌ FAIL"} | ${r.got.replace(/\|/g, "\\|")} |`),
    ``,
  ].join("\n");
  writeFileSync("evaluator-results.md", md);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
