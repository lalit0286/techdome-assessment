import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zEye } from "@/server/lib/schemas";
import { removeMedicine, updateMedicine } from "@/server/services/clinical";

export const PATCH = route(
  {
    roles: ["DOCTOR"],
    body: z.object({
      eye: zEye.nullable().optional(),
      dose: z.string().max(60).nullable().optional(),
      frequency: z.string().max(60).nullable().optional(),
      duration: z.string().max(60).nullable().optional(),
      overrideReason: z.string().max(300).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => ({ medicine: await updateMedicine(id(params.id), id(params.mid), body, user.id) }),
);
export const DELETE = route({ roles: ["DOCTOR"] }, async ({ params, user }) => {
  await removeMedicine(id(params.id), id(params.mid), user.id);
  return { ok: true };
});
