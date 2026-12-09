import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zBed, zDate, zEye } from "@/server/lib/schemas";
import { bookingContext, saveBooking } from "@/server/services/counselor";

export const GET = route({ roles: ["COUNSELOR", "DOCTOR", "BILLING", "FRONT_OFFICE", "ADMIN"] }, async ({ params }) => bookingContext(id(params.id)));

export const POST = route(
  {
    roles: ["COUNSELOR"],
    body: z.object({
      action: z.enum(["PENDING", "CONFIRM", "POSTPONE", "CANCEL"]),
      surgeonId: z.number().int().positive().nullable().optional(),
      surgeryDate: zDate.nullable().optional(),
      theatre: z.string().nullable().optional(),
      slot: z.string().nullable().optional(),
      operationType: z.string().nullable().optional(),
      anaesthesia: z.string().nullable().optional(),
      eye: zEye.nullable().optional(),
      bedCategory: zBed.nullable().optional(),
      payor: z.string().nullable().optional(),
      discountBp: z.number().int().min(0).max(10000).optional(),
      followUpDate: zDate.nullable().optional(),
      reason: z.string().max(300).nullable().optional(),
      version: z.number().int().optional(),
    }),
  },
  async ({ params, body, user }) => {
    const { action, ...form } = body;
    return { booking: await saveBooking(id(params.id), action, form, user.id) };
  },
);
