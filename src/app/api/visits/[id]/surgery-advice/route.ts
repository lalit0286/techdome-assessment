import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zEye } from "@/server/lib/schemas";
import { removeSurgeryAdvice, saveSurgeryAdvice } from "@/server/services/clinical";

export const PUT = route(
  {
    roles: ["DOCTOR"],
    body: z.object({ packageId: z.number().int().positive(), eye: zEye, priority: z.enum(["ROUTINE", "URGENT"]), note: z.string().max(500).nullable().optional() }),
  },
  async ({ params, body, user }) => ({ advice: await saveSurgeryAdvice(id(params.id), body, user.id) }),
);
export const DELETE = route({ roles: ["DOCTOR"] }, async ({ params, user }) => {
  await removeSurgeryAdvice(id(params.id), user.id);
  return { ok: true };
});
