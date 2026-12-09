import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zEye } from "@/server/lib/schemas";
import { addMedicine } from "@/server/services/clinical";

export const POST = route(
  {
    roles: ["DOCTOR"],
    body: z.object({
      medicineId: z.number().int().positive(),
      eye: zEye.nullable().optional(),
      dose: z.string().max(60).nullable().optional(),
      frequency: z.string().max(60).nullable().optional(),
      duration: z.string().max(60).nullable().optional(),
      overrideReason: z.string().max(300).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => ({ medicine: await addMedicine(id(params.id), body, user.id) }),
);
