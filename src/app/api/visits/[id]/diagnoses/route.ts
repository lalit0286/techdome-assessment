import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zEye } from "@/server/lib/schemas";
import { addDiagnosis } from "@/server/services/clinical";

export const POST = route(
  { roles: ["DOCTOR"], body: z.object({ diagnosisId: z.number().int().positive(), eye: zEye.nullable().optional() }) },
  async ({ params, body, user }) => ({ diagnosis: await addDiagnosis(id(params.id), body, user.id) }),
);
