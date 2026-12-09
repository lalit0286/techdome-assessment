import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zBed, zEye } from "@/server/lib/schemas";
import { deleteDraft, getBill, updateDraft } from "@/server/services/billing";

export const GET = route({ roles: ["BILLING", "ADMIN", "COUNSELOR", "FRONT_OFFICE"] }, async ({ params }) => getBill(id(params.id)));

export const PUT = route(
  {
    roles: ["BILLING"],
    body: z.object({
      version: z.number().int().optional(),
      bedCategory: zBed.optional(),
      autoAdjust: z.boolean().optional(),
      lines: z
        .array(
          z.object({
            id: z.number().int().optional(),
            kind: z.enum(["SERVICE", "ORDER", "PACKAGE"]),
            serviceId: z.number().int().positive().nullable().optional(),
            sourceOrderId: z.number().int().positive().nullable().optional(),
            bookingId: z.number().int().positive().nullable().optional(),
            eye: zEye.nullable().optional(),
            qty: z.number().int().min(1).max(999).optional(),
            discountBp: z.number().int().min(0).max(10000).optional(),
          }),
        )
        .optional(),
      payments: z
        .array(z.object({ mode: z.enum(["CASH", "UPI", "CARD", "CHEQUE", "NEFT"]), amountPaise: z.number().int().min(0), reference: z.string().max(60).nullable().optional() }))
        .optional(),
    }),
  },
  async ({ params, body, user }) => updateDraft(id(params.id), body, user.id),
);

export const DELETE = route({ roles: ["BILLING"] }, async ({ params, user }) => {
  await deleteDraft(id(params.id), user.id);
  return { ok: true };
});
