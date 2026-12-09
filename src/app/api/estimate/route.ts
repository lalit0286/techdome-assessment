import { z } from "zod";
import { route } from "@/server/lib/http";
import { zBed } from "@/server/lib/schemas";
import { estimate } from "@/server/services/counselor";

export const POST = route(
  { roles: ["COUNSELOR", "BILLING"], body: z.object({ packageId: z.number().int().positive(), bedCategory: zBed, discountBp: z.number().int().min(0).max(10000) }) },
  async ({ body }) => estimate(body.packageId, body.bedCategory, body.discountBp),
);
