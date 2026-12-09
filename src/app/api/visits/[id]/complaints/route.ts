import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zDate, zUnit } from "@/server/lib/schemas";
import { addComplaint } from "@/server/services/clinical";

export const POST = route(
  {
    roles: ["OPTOMETRIST", "DOCTOR"],
    body: z.object({
      complaintId: z.number().int().positive(),
      durationValue: z.number().int().min(0).max(120).optional(),
      durationUnit: zUnit.optional(),
      startDate: zDate.optional(),
      site: z.enum(["RE", "LE", "BE", "RE>LE", "LE>RE", "NA"]).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => ({ complaint: await addComplaint(id(params.id), body, user.id) }),
);
