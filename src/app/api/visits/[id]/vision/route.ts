import { z } from "zod";
import { id, route } from "@/server/lib/http";
import { upsertVision } from "@/server/services/clinical";

export const PUT = route(
  {
    roles: ["OPTOMETRIST"],
    body: z.object({
      kind: z.enum(["UNAIDED", "PINHOLE", "GLASSES", "BCVA"]),
      eye: z.enum(["RE", "LE"]),
      distance: z.string().max(10).nullable().optional(),
      near: z.string().max(10).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => ({ vision: await upsertVision(id(params.id), body, user.id) }),
);
