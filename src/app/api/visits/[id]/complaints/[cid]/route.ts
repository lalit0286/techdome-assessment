import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zDate, zUnit } from "@/server/lib/schemas";
import { removeComplaint, updateComplaint } from "@/server/services/clinical";

export const PATCH = route(
  {
    roles: ["OPTOMETRIST", "DOCTOR"],
    body: z.object({
      durationValue: z.number().int().min(0).max(120).optional(),
      durationUnit: zUnit.optional(),
      startDate: zDate.optional(),
      site: z.enum(["RE", "LE", "BE", "RE>LE", "LE>RE", "NA"]).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => ({ complaint: await updateComplaint(id(params.id), id(params.cid), body, user.id) }),
);
export const DELETE = route({ roles: ["OPTOMETRIST", "DOCTOR"] }, async ({ params, user }) => {
  await removeComplaint(id(params.id), id(params.cid), user.id);
  return { ok: true };
});
