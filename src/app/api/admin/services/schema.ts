import { z } from "zod";

export const zService = z.object({
  code: z.string().trim().min(1, "Code is required").max(20),
  name: z.string().trim().min(1, "Name is required").max(120),
  department: z.string().trim().min(1, "Department is required"),
  category: z.string().trim().min(1, "Category is required"),
  type: z.enum(["OPD", "IPD", "ALL"]),
  eyeRelated: z.boolean(),
  rateEditable: z.boolean(),
  active: z.boolean(),
  maxDiscountPctBp: z.number().int().min(0).max(10000).optional(),
  rates: z.record(z.string(), z.number().int().min(0)).optional(),
});
