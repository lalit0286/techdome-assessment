import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { zDiopter } from "@/server/lib/schemas";
import { saveGlassRx } from "@/server/services/clinical";

const axis = z.number().int().min(-999).max(999).nullable().optional();
export const PUT = route(
  {
    roles: ["OPTOMETRIST"],
    body: z.object({
      version: z.number().int().optional(),
      reSph: zDiopter, reCyl: zDiopter, reAxis: axis, reAdd: zDiopter, reNearSphOverride: zDiopter,
      leSph: zDiopter, leCyl: zDiopter, leAxis: axis, leAdd: zDiopter, leNearSphOverride: zDiopter,
    }),
  },
  async ({ params, body, user }) => ({ glassRx: await saveGlassRx(id(params.id), body, user.id) }),
);
