import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { addHistory } from "@/server/services/patients";

export const POST = route(
  {
    roles: ["OPTOMETRIST", "DOCTOR"],
    body: z.object({ type: z.enum(["OCULAR", "SYSTEMIC", "FAMILY"]), name: z.string().trim().min(1), relation: z.string().nullable().optional() }),
  },
  async ({ params, body, user }) => ({ history: await addHistory(id(params.id), body, user.id) }),
);
