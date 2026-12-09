import { z } from "zod";
import { route } from "@/server/lib/http";
import { createAdvance } from "@/server/services/billing";

export const POST = route(
  {
    roles: ["BILLING"],
    body: z.object({ patientId: z.number().int().positive(), amountPaise: z.number().int().positive(), payType: z.enum(["CASH", "UPI", "CARD", "CHEQUE", "NEFT"]) }),
  },
  async ({ body, user }) => ({ receipt: await createAdvance(body, user.id) }),
);
