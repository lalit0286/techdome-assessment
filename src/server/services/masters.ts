/** Master data: type-ahead search, pricing lookups (all cached) and admin writes (invalidate). */
import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { BED_CATEGORIES } from "@/lib/config";
import { norm } from "@/lib/calc";
import { getDb, type DbOrTx } from "../db";
import {
  complaintMaster,
  diagnosisMaster,
  historyMaster,
  holidays,
  medicineMaster,
  packageRates,
  packages,
  rateListItems,
  services,
  users,
} from "../db/schema";
import { cached, invalidate, type Namespace } from "../lib/cache";
import { audit } from "../lib/audit";
import { conflict, notFound, unprocessable, uniqueViolation } from "../lib/errors";

export type MasterKind = "complaints" | "medicines" | "diagnoses" | "history" | "services";

const LIMIT = 20;

function likeEsc(q: string) {
  return q.replace(/[%_\\]/g, (m) => "\\" + m);
}

/**
 * Contains matching with starts-with first; with an empty query, isDefault items first.
 * Results are cached per (master, normalised query) under the master's version.
 */
export async function searchMaster(kind: MasterKind, q: string, opts: { type?: string } = {}) {
  const qn = q.trim().toLowerCase();
  const key = `search:${opts.type ?? ""}:${qn}`;
  return cached(kind as Namespace, key, () => loadSearch(kind, qn, opts));
}

async function loadSearch(kind: MasterKind, q: string, opts: { type?: string }) {
  const db = getDb();
  const contains = `%${likeEsc(q)}%`;
  const starts = `${likeEsc(q)}%`;
  switch (kind) {
    case "complaints": {
      const t = complaintMaster;
      return db
        .select({ id: t.id, name: t.name, eyeRelated: t.eyeRelated, isDefault: t.isDefault })
        .from(t)
        .where(and(eq(t.active, true), q ? ilike(t.name, contains) : undefined))
        .orderBy(sql`(${t.name} ilike ${starts}) desc`, sql`${t.isDefault} desc`, asc(t.name))
        .limit(LIMIT);
    }
    case "diagnoses": {
      const t = diagnosisMaster;
      return db
        .select({ id: t.id, name: t.name, icd: t.icd, eyeRelated: t.eyeRelated, isDefault: t.isDefault })
        .from(t)
        .where(and(eq(t.active, true), q ? or(ilike(t.name, contains), ilike(t.icd, contains)) : undefined))
        .orderBy(sql`(${t.name} ilike ${starts} or ${t.icd} ilike ${starts}) desc`, sql`${t.isDefault} desc`, asc(t.name))
        .limit(LIMIT);
    }
    case "medicines": {
      const t = medicineMaster;
      return db
        .select({
          id: t.id,
          name: t.name,
          salt: t.salt,
          form: t.form,
          eyeRelated: t.eyeRelated,
          isDefault: t.isDefault,
          defaultDose: t.defaultDose,
          defaultFrequency: t.defaultFrequency,
          defaultDuration: t.defaultDuration,
        })
        .from(t)
        .where(and(eq(t.active, true), q ? or(ilike(t.name, contains), ilike(t.salt, contains)) : undefined))
        .orderBy(sql`(${t.name} ilike ${starts}) desc`, sql`${t.isDefault} desc`, asc(t.name))
        .limit(LIMIT);
    }
    case "history": {
      const t = historyMaster;
      return db
        .select({ id: t.id, name: t.name, type: t.type })
        .from(t)
        .where(and(eq(t.active, true), opts.type ? eq(t.type, opts.type) : undefined, q ? ilike(t.name, contains) : undefined))
        .orderBy(sql`(${t.name} ilike ${starts}) desc`, asc(t.name))
        .limit(LIMIT);
    }
    case "services": {
      const t = services;
      return db
        .select({
          id: t.id,
          code: t.code,
          name: t.name,
          department: t.department,
          category: t.category,
          type: t.type,
          eyeRelated: t.eyeRelated,
          maxDiscountPctBp: t.maxDiscountPctBp,
        })
        .from(t)
        .where(
          and(
            eq(t.active, true),
            q ? or(ilike(t.name, contains), ilike(t.code, contains), ilike(t.category, contains), ilike(t.department, contains)) : undefined,
          ),
        )
        .orderBy(sql`(${t.name} ilike ${starts} or ${t.code} ilike ${starts}) desc`, asc(t.name))
        .limit(LIMIT);
    }
  }
}

/** Distinct salts for the allergy type-ahead (from the medicine master). */
export async function searchSalts(q: string) {
  const qn = q.trim().toLowerCase();
  return cached("medicines", `salts:${qn}`, async () => {
    const rows = await getDb().select({ salt: medicineMaster.salt }).from(medicineMaster).where(eq(medicineMaster.active, true));
    const all = new Map<string, string>();
    for (const r of rows) for (const s of r.salt.split(/[+,/]/).map((x) => x.trim()).filter(Boolean)) all.set(norm(s), s);
    const list = [...all.values()].filter((s) => s.toLowerCase().includes(qn));
    list.sort((a, b) => Number(b.toLowerCase().startsWith(qn)) - Number(a.toLowerCase().startsWith(qn)) || a.localeCompare(b));
    return list.slice(0, LIMIT);
  });
}

// ----------------------------------------------------------------- pricing (cached)
export interface ServicePrice {
  serviceId: number;
  name: string;
  eyeRelated: boolean;
  ratePaise: number | null;
  maxDiscountBp: number;
}

export async function serviceRate(serviceId: number, bed: string) {
  return cached("rates", `svc:${serviceId}:${bed}`, async (): Promise<ServicePrice | null> => {
    const [s] = await getDb()
      .select({
        serviceId: services.id,
        name: services.name,
        eyeRelated: services.eyeRelated,
        active: services.active,
        maxDiscountBp: services.maxDiscountPctBp,
        ratePaise: rateListItems.ratePaise,
      })
      .from(services)
      .leftJoin(rateListItems, and(eq(rateListItems.serviceId, services.id), eq(rateListItems.bedCategory, bed)))
      .where(eq(services.id, serviceId));
    if (!s) return null;
    return { serviceId: s.serviceId, name: s.name, eyeRelated: s.eyeRelated, ratePaise: s.ratePaise, maxDiscountBp: s.maxDiscountBp };
  });
}

export interface PackagePrice {
  packageId: number;
  code: string;
  name: string;
  eyeRelated: boolean;
  maxDiscountBp: number;
  rates: Record<string, number>;
}
export async function packagePrice(packageId: number) {
  return cached("packages", `pkg:${packageId}`, async (): Promise<PackagePrice | null> => {
    const db = getDb();
    const [p] = await db.select().from(packages).where(eq(packages.id, packageId));
    if (!p) return null;
    const rates = await db.select().from(packageRates).where(eq(packageRates.packageId, packageId));
    return {
      packageId: p.id,
      code: p.code,
      name: p.name,
      eyeRelated: p.eyeRelated,
      maxDiscountBp: p.maxDiscountPctBp,
      rates: Object.fromEntries(rates.map((r) => [r.bedCategory, r.ratePaise])),
    };
  });
}

export async function listPackages() {
  return cached("packages", "all", async () => {
    const db = getDb();
    const ps = await db.select().from(packages).where(eq(packages.active, true)).orderBy(asc(packages.name));
    const rates = await db.select().from(packageRates);
    return ps.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      eyeRelated: p.eyeRelated,
      maxDiscountBp: p.maxDiscountPctBp,
      rates: Object.fromEntries(rates.filter((r) => r.packageId === p.id).map((r) => [r.bedCategory, r.ratePaise])),
    }));
  });
}

export async function holidayList() {
  return cached("holidays", "all", async () => (await getDb().select().from(holidays)).map((h) => h.date));
}

export async function doctorList() {
  return cached("doctors", "all", () =>
    getDb()
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "DOCTOR"), eq(users.active, true)))
      .orderBy(asc(users.name)),
  );
}

// ----------------------------------------------------------------- inline "+ Add as new"
export async function addClinicalMaster(
  kind: "complaints" | "medicines" | "diagnoses" | "history",
  input: { name: string; eyeRelated?: boolean; salt?: string; icd?: string; type?: string },
  userId: number,
) {
  const db = getDb();
  const name = input.name.trim();
  if (!name) throw unprocessable("Name is required");
  try {
    const row = await db.transaction(async (tx) => {
      let created: { id: number };
      if (kind === "complaints") {
        [created] = await tx
          .insert(complaintMaster)
          .values({ name, nameNorm: norm(name), eyeRelated: input.eyeRelated ?? true, createdBy: userId, updatedBy: userId })
          .returning();
      } else if (kind === "medicines") {
        if (!input.salt?.trim()) throw unprocessable("Salt is required for a medicine");
        [created] = await tx
          .insert(medicineMaster)
          .values({
            name,
            nameNorm: norm(name),
            salt: input.salt.trim(),
            eyeRelated: input.eyeRelated ?? true,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();
      } else if (kind === "diagnoses") {
        [created] = await tx
          .insert(diagnosisMaster)
          .values({ name, nameNorm: norm(name), icd: input.icd ?? null, eyeRelated: input.eyeRelated ?? true, createdBy: userId, updatedBy: userId })
          .returning();
      } else {
        if (!input.type) throw unprocessable("History type is required");
        [created] = await tx.insert(historyMaster).values({ type: input.type, name, nameNorm: norm(name) }).returning();
      }
      await audit(tx, userId, `master.${kind}`, created.id, "CREATE", null, created);
      return created;
    });
    await invalidate(kind as Namespace);
    return row;
  } catch (e) {
    if (uniqueViolation(e)) throw conflict(`"${name}" already exists`);
    throw e;
  }
}

// ----------------------------------------------------------------- admin: services & rates
export async function listServicesAdmin() {
  return getDb().select().from(services).orderBy(asc(services.name));
}

export interface ServiceInput {
  code: string;
  name: string;
  department: string;
  category: string;
  type: "OPD" | "IPD" | "ALL";
  eyeRelated: boolean;
  rateEditable: boolean;
  active: boolean;
  maxDiscountPctBp?: number;
  rates?: Partial<Record<string, number>>; // paise per bed category, written straight to the rate list
}

export async function createService(input: ServiceInput, userId: number) {
  const db = getDb();
  try {
    const row = await db.transaction(async (tx) => {
      const [s] = await tx
        .insert(services)
        .values({
          code: input.code.trim(),
          codeNorm: norm(input.code),
          name: input.name.trim(),
          nameNorm: norm(input.name),
          department: input.department,
          category: input.category,
          type: input.type,
          eyeRelated: input.eyeRelated,
          rateEditable: input.rateEditable,
          active: input.active,
          maxDiscountPctBp: input.maxDiscountPctBp ?? 0,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();
      if (input.rates) await writeRates(tx, s.id, input.rates, userId);
      await audit(tx, userId, "service", s.id, "CREATE", null, { ...s, rates: input.rates });
      return s;
    });
    await invalidate("services", "rates");
    return row;
  } catch (e) {
    const u = uniqueViolation(e);
    if (u === "services_code_uq") throw conflict(`Service code "${input.code}" already exists`);
    if (u === "services_name_uq") throw conflict(`Service name "${input.name}" already exists`);
    throw e;
  }
}

export async function updateService(id: number, input: ServiceInput, userId: number) {
  const db = getDb();
  try {
    const row = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(services).where(eq(services.id, id)).for("update");
      if (!before) throw notFound("Service");
      if (before.department !== input.department) throw unprocessable("Department can't change after save");
      const [s] = await tx
        .update(services)
        .set({
          code: input.code.trim(),
          codeNorm: norm(input.code),
          name: input.name.trim(),
          nameNorm: norm(input.name),
          category: input.category,
          type: input.type,
          eyeRelated: input.eyeRelated,
          rateEditable: input.rateEditable,
          active: input.active,
          maxDiscountPctBp: input.maxDiscountPctBp ?? before.maxDiscountPctBp,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(services.id, id))
        .returning();
      if (input.rates) await writeRates(tx, id, input.rates, userId);
      await audit(tx, userId, "service", id, "UPDATE", before, { ...s, rates: input.rates });
      return s;
    });
    await invalidate("services", "rates");
    return row;
  } catch (e) {
    const u = uniqueViolation(e);
    if (u === "services_code_uq") throw conflict(`Service code "${input.code}" already exists`);
    if (u === "services_name_uq") throw conflict(`Service name "${input.name}" already exists`);
    throw e;
  }
}

async function writeRates(tx: DbOrTx, serviceId: number, rates: Partial<Record<string, number>>, userId: number) {
  for (const bed of BED_CATEGORIES) {
    const v = rates[bed];
    if (v == null) continue;
    if (!Number.isInteger(v) || v < 0) throw unprocessable("Rates must be ≥ 0");
    await tx
      .insert(rateListItems)
      .values({ serviceId, bedCategory: bed, ratePaise: v, createdBy: userId, updatedBy: userId })
      .onConflictDoUpdate({
        target: [rateListItems.serviceId, rateListItems.bedCategory],
        set: { ratePaise: v, updatedBy: userId, updatedAt: new Date() },
      });
  }
}

/** Rate grid: every service (bulk "load all services") with its rate per bed category. */
export async function rateGrid() {
  const db = getDb();
  const svc = await db.select().from(services).orderBy(asc(services.department), asc(services.name));
  const rates = await db.select().from(rateListItems);
  return svc.map((s) => ({
    serviceId: s.id,
    code: s.code,
    name: s.name,
    department: s.department,
    active: s.active,
    maxDiscountPctBp: s.maxDiscountPctBp,
    rates: Object.fromEntries(rates.filter((r) => r.serviceId === s.id).map((r) => [r.bedCategory, r.ratePaise])) as Record<string, number>,
  }));
}

export async function saveRateGrid(rows: { serviceId: number; maxDiscountPctBp: number; rates: Partial<Record<string, number>> }[], userId: number) {
  const db = getDb();
  await db.transaction(async (tx) => {
    const ids = rows.map((r) => r.serviceId);
    const beforeRows = ids.length ? await tx.select().from(rateListItems).where(inArray(rateListItems.serviceId, ids)) : [];
    for (const r of rows) {
      if (r.maxDiscountPctBp < 0 || r.maxDiscountPctBp > 10000) throw unprocessable("Max discount must be 0–100%");
      await tx.update(services).set({ maxDiscountPctBp: r.maxDiscountPctBp, updatedBy: userId, updatedAt: new Date() }).where(eq(services.id, r.serviceId));
      await writeRates(tx, r.serviceId, r.rates, userId);
      await audit(
        tx,
        userId,
        "rate_list",
        r.serviceId,
        "UPDATE",
        beforeRows.filter((b) => b.serviceId === r.serviceId).map((b) => ({ bed: b.bedCategory, rate: b.ratePaise })),
        r,
      );
    }
  });
  await invalidate("rates", "services");
}

// ----------------------------------------------------------------- admin: clinical masters
export async function listClinicalAdmin(kind: "complaints" | "medicines") {
  const db = getDb();
  return kind === "complaints"
    ? db.select().from(complaintMaster).orderBy(asc(complaintMaster.name))
    : db.select().from(medicineMaster).orderBy(asc(medicineMaster.name));
}

export async function updateClinicalMaster(
  kind: "complaints" | "medicines",
  id: number,
  input: { name: string; eyeRelated: boolean; active: boolean; isDefault?: boolean; salt?: string; defaultDose?: string | null; defaultFrequency?: string | null; defaultDuration?: string | null },
  userId: number,
) {
  const db = getDb();
  const table = kind === "complaints" ? complaintMaster : medicineMaster;
  try {
    const row = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(table).where(eq(table.id, id)).for("update");
      if (!before) throw notFound("Master item");
      const set: Record<string, unknown> = {
        name: input.name.trim(),
        nameNorm: norm(input.name),
        eyeRelated: input.eyeRelated,
        active: input.active,
        isDefault: input.isDefault ?? before.isDefault,
        updatedBy: userId,
        updatedAt: new Date(),
      };
      if (kind === "medicines") {
        if (!input.salt?.trim()) throw unprocessable("Salt is required");
        Object.assign(set, {
          salt: input.salt.trim(),
          defaultDose: input.defaultDose ?? null,
          defaultFrequency: input.defaultFrequency ?? null,
          defaultDuration: input.defaultDuration ?? null,
        });
      }
      const [after] = await tx.update(table).set(set).where(eq(table.id, id)).returning();
      await audit(tx, userId, `master.${kind}`, id, "UPDATE", before, after);
      return after;
    });
    await invalidate(kind);
    return row;
  } catch (e) {
    if (uniqueViolation(e)) throw conflict(`"${input.name}" already exists`);
    throw e;
  }
}
