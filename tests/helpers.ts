import { eq } from "drizzle-orm";
import { getDb } from "@/server/db";
import { medicineMaster, packages, services, users as usersT } from "@/server/db/schema";
import * as billing from "@/server/services/billing";
import * as clinical from "@/server/services/clinical";
import * as counselor from "@/server/services/counselor";
import * as masters from "@/server/services/masters";
import * as patients from "@/server/services/patients";
import * as visits from "@/server/services/visits";

export { billing, clinical, counselor, masters, patients, visits };

const db = getDb();
const u = async (username: string) => (await db.select().from(usersT).where(eq(usersT.username, username)))[0].id;
export const users = {
  fo: await u("frontoffice"),
  optom: await u("optom"),
  doctor: await u("arjun"),
  counselor: await u("counselor"),
  billing: await u("billing"),
  admin: await u("admin"),
};

let mobile = 9300000000;
export async function newPatient(first: string, last: string) {
  const p = await patients.registerPatient({ firstName: first, lastName: last, gender: "M", age: 60, mobile: String(mobile++), confirmDuplicate: true }, users.fo);
  const v = await visits.createVisit(p.id, users.doctor, users.fo);
  return { patientId: p.id, visitId: v.visit.id };
}

export async function medicine(name: string) {
  return (await db.select().from(medicineMaster).where(eq(medicineMaster.name, name)))[0].id;
}

export async function signedWithAdvice(first: string, last: string) {
  const { visitId } = await newPatient(first, last);
  await clinical.sendToDoctor(visitId, users.optom);
  const [mics] = await db.select().from(packages).where(eq(packages.code, "MICS"));
  await clinical.saveSurgeryAdvice(visitId, { packageId: mics.id, eye: "LE", priority: "ROUTINE" }, users.doctor);
  await clinical.signVisit(visitId, users.doctor);
  return visitId;
}

/** A draft with one ₹500 consultation; with a matching CASH row if `paid`. */
export async function consultDraft(patientId: number, paid: boolean) {
  const [cons] = await db.select().from(services).where(eq(services.code, "CONS"));
  const b = await billing.createBill({ patientId, visitId: null }, users.billing);
  await billing.updateDraft(
    b.id,
    { lines: [{ kind: "SERVICE", serviceId: cons.id }], payments: paid ? [{ mode: "CASH", amountPaise: 50000 }] : [] },
    users.billing,
  );
  return b.id;
}
