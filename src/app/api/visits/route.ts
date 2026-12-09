import { z } from "zod";
import { route } from "@/server/lib/http";
import { createVisit } from "@/server/services/visits";

/** Idempotent: one visit per patient per day. A second call returns the same visit (200, created=false). */
export const POST = route(
  { roles: ["FRONT_OFFICE"], body: z.object({ patientId: z.number().int().positive(), doctorId: z.number().int().positive() }) },
  async ({ body, user }) => createVisit(body.patientId, body.doctorId, user.id),
);
