import { z } from "zod";
import { MASTER_ADD } from "@/lib/config";
import { markCache } from "@/server/lib/cache";
import { forbidden, notFound } from "@/server/lib/errors";
import { ALL_ROLES, route } from "@/server/lib/http";
import { addClinicalMaster, searchMaster, searchSalts, type MasterKind } from "@/server/services/masters";

const KINDS = ["complaints", "medicines", "diagnoses", "history", "services", "salts"];

/** Type-ahead search. Cached (X-Cache: HIT|MISS); invalidated on any write to that master. */
export const GET = route({ roles: ALL_ROLES }, async ({ params, query, headers }) => {
  const kind = params.kind;
  if (!KINDS.includes(kind)) throw notFound("Master");
  const q = query.get("q") ?? "";
  if (kind === "salts") {
    const r = await searchSalts(q);
    markCache(headers, r.hit);
    return { items: r.value };
  }
  const r = await searchMaster(kind as MasterKind, q, { type: query.get("type") ?? undefined });
  markCache(headers, r.hit);
  return { items: r.value };
});

/** "+ Add 'xyz' as new" from an inline type-ahead — needs the master-add permission. */
export const POST = route(
  {
    roles: ALL_ROLES,
    body: z.object({
      name: z.string().trim().min(1).max(120),
      eyeRelated: z.boolean().optional(),
      salt: z.string().trim().max(120).optional(),
      icd: z.string().trim().max(20).optional(),
      type: z.enum(["OCULAR", "SYSTEMIC", "FAMILY"]).optional(),
    }),
  },
  async ({ params, body, user }) => {
    const kind = params.kind as "complaints" | "medicines" | "diagnoses" | "history";
    if (!MASTER_ADD[kind]) throw notFound("Master");
    if (!MASTER_ADD[kind].includes(user.role)) throw forbidden("You don't have permission to add to this master");
    return { item: await addClinicalMaster(kind, body, user.id) };
  },
);
