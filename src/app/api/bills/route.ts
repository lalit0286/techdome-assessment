import { z } from "zod";
import { route } from "@/server/lib/http";
import { zBed } from "@/server/lib/schemas";
import { createBill } from "@/server/services/billing";

export const POST = route(
  {
    roles: ["BILLING"],
    body: z.object({
      patientId: z.number().int().positive(),
      visitId: z.number().int().positive().nullable().optional(),
      doctorId: z.number().int().positive().nullable().optional(),
      bedCategory: zBed.optional(),
    }),
  },
  async ({ body, user }) => ({ bill: await createBill(body, user.id) }),
);
