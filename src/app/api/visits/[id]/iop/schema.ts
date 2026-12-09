import { z } from "zod";

const n = z.number().min(-999).max(9999).nullable().optional();
export const zIop = z.object({
  takenAt: z.string().regex(/^\d{2}:\d{2}$/),
  method: z.string().min(1),
  reIop: n,
  leIop: n,
  reCct: z.number().int().min(0).max(9999).nullable().optional(),
  leCct: z.number().int().min(0).max(9999).nullable().optional(),
  version: z.number().int().optional(),
});
