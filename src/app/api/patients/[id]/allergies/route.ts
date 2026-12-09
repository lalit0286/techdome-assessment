import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { addAllergy } from "@/server/services/patients";

export const POST = route(
  { roles: ["OPTOMETRIST", "DOCTOR"], body: z.object({ salt: z.string().trim().nullable().optional(), nkda: z.boolean().optional() }) },
  async ({ params, body, user }) => ({ allergy: await addAllergy(id(params.id), body, user.id) }),
);
