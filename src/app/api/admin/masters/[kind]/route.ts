import { z } from "zod";
import { notFound } from "@/server/lib/errors";
import { route } from "@/server/lib/http";
import { addClinicalMaster, listClinicalAdmin } from "@/server/services/masters";

const kinds = ["complaints", "medicines"] as const;
type K = (typeof kinds)[number];
const check = (k: string): K => {
  if (!(kinds as readonly string[]).includes(k)) throw notFound("Master");
  return k as K;
};

export const GET = route({ roles: ["ADMIN"] }, async ({ params }) => ({ items: await listClinicalAdmin(check(params.kind)) }));
export const POST = route(
  { roles: ["ADMIN"], body: z.object({ name: z.string().trim().min(1).max(120), eyeRelated: z.boolean().optional(), salt: z.string().trim().max(120).optional() }) },
  async ({ params, body, user }) => ({ item: await addClinicalMaster(check(params.kind), body, user.id) }),
);
