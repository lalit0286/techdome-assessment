/** One-command, idempotent seed from data/eye-emr-seed.json (or SEED_FILE). Masters are
 *  upserted by their de-duplication key, so re-running never creates duplicates. */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { norm } from "../src/lib/calc";
import { getDb, getPool } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { hashPassword } from "../src/server/lib/password";

const file = process.env.SEED_FILE ?? "data/eye-emr-seed.json";
const seed = JSON.parse(readFileSync(file, "utf8"));
const db = getDb();
const pw = process.env.SEED_PASSWORD;
if (!pw) throw new Error("SEED_PASSWORD is not set");
const paise = (r: number) => Math.round(r * 100);

await db.transaction(async (tx) => {
  for (const u of seed.users) {
    await tx
      .insert(s.users)
      .values({ username: u.username, name: u.name, role: u.role, passwordHash: hashPassword(pw) })
      .onConflictDoUpdate({ target: s.users.username, set: { name: u.name, role: u.role, passwordHash: hashPassword(pw) } });
  }
  for (const c of seed.complaints) {
    await tx
      .insert(s.complaintMaster)
      .values({ name: c.name, nameNorm: norm(c.name), eyeRelated: c.eyeRelated, isDefault: !!c.isDefault })
      .onConflictDoUpdate({ target: s.complaintMaster.nameNorm, set: { eyeRelated: c.eyeRelated, isDefault: !!c.isDefault } });
  }
  for (const m of seed.medicines) {
    const v = {
      name: m.name,
      nameNorm: norm(m.name),
      salt: m.salt,
      form: m.form,
      eyeRelated: m.eyeRelated,
      defaultDose: m.dose,
      defaultFrequency: m.frequency,
      defaultDuration: m.duration,
      isDefault: !!m.isDefault,
    };
    await tx.insert(s.medicineMaster).values(v).onConflictDoUpdate({ target: s.medicineMaster.nameNorm, set: v });
  }
  for (const d of seed.diagnoses) {
    const v = { name: d.name, nameNorm: norm(d.name), icd: d.icd, eyeRelated: d.eyeRelated, isDefault: !!d.isDefault };
    await tx.insert(s.diagnosisMaster).values(v).onConflictDoUpdate({ target: s.diagnosisMaster.nameNorm, set: v });
  }
  for (const h of seed.history) {
    await tx.insert(s.historyMaster).values({ type: h.type, name: h.name, nameNorm: norm(h.name) }).onConflictDoNothing();
  }
  for (const sv of seed.services) {
    const v = {
      code: sv.code,
      codeNorm: norm(sv.code),
      name: sv.name,
      nameNorm: norm(sv.name),
      department: sv.department,
      category: sv.category,
      type: sv.type,
      eyeRelated: sv.eyeRelated,
      rateEditable: false,
      maxDiscountPctBp: Math.round(sv.maxDiscountPct * 100),
    };
    const [row] = await tx.insert(s.services).values(v).onConflictDoUpdate({ target: s.services.codeNorm, set: v }).returning();
    for (const [bed, r] of Object.entries(sv.rates as Record<string, number>)) {
      await tx
        .insert(s.rateListItems)
        .values({ serviceId: row.id, bedCategory: bed, ratePaise: paise(r) })
        .onConflictDoUpdate({ target: [s.rateListItems.serviceId, s.rateListItems.bedCategory], set: { ratePaise: paise(r) } });
    }
  }
  for (const p of seed.packages) {
    const [row] = await tx
      .insert(s.packages)
      .values({ code: p.code, name: p.name, maxDiscountPctBp: Math.round(p.maxDiscountPct * 100) })
      .onConflictDoUpdate({ target: s.packages.code, set: { name: p.name, maxDiscountPctBp: Math.round(p.maxDiscountPct * 100) } })
      .returning();
    for (const [bed, r] of Object.entries(p.rates as Record<string, number>)) {
      await tx
        .insert(s.packageRates)
        .values({ packageId: row.id, bedCategory: bed, ratePaise: paise(r) })
        .onConflictDoUpdate({ target: [s.packageRates.packageId, s.packageRates.bedCategory], set: { ratePaise: paise(r) } });
    }
  }
  for (const h of seed.holidays) {
    await tx.insert(s.holidays).values(h).onConflictDoUpdate({ target: s.holidays.date, set: { name: h.name } });
  }
});

const [{ n }] = (await db.execute(sql`select count(*)::int as n from services`)).rows as { n: number }[];
console.log(`seeded from ${file}: ${seed.users.length} users, ${n} services`);
await getPool().end();
