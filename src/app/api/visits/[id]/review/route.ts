import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zUnit } from "@/server/lib/schemas";
import { setReview } from "@/server/services/clinical";

export const PUT = route(
  { roles: ["DOCTOR"], body: z.object({ value: z.number().int().min(1).max(120), unit: zUnit }) },
  async ({ params, body, user }) => ({ visit: await setReview(id(params.id), body, user.id) }),
);
