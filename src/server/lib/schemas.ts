import { z } from "zod";

export const zEye = z.enum(["RE", "LE", "BE"]);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const zUnit = z.enum(["D", "W", "M", "Y"]);
export const zBed = z.enum(["GENERAL", "TWIN", "PRIVATE", "DELUXE"]);
export const zPaise = z.number().int().min(0);
export const zDiopter = z.number().min(-99).max(99).nullable().optional();
