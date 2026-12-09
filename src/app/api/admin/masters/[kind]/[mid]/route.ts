import { z } from "zod";
import { notFound } from "@/server/lib/errors";
import { id, route } from "@/server/lib/http";
import { updateClinicalMaster } from "@/server/services/masters";

export const PUT = route(
  {
    roles: ["ADMIN"],
    body: z.object({
      name: z.string().trim().min(1).max(120),
      eyeRelated: z.boolean(),
      active: z.boolean(),
      isDefault: z.boolean().optional(),
      salt: z.string().trim().max(120).optional(),
      defaultDose: z.string().max(60).nullable().optional(),
      defaultFrequency: z.string().max(60).nullable().optional(),
      defaultDuration: z.string().max(60).nullable().optional(),
    }),
  },
  async ({ params, body, user }) => {
    if (params.kind !== "complaints" && params.kind !== "medicines") throw notFound("Master");
    return { item: await updateClinicalMaster(params.kind, id(params.mid), body, user.id) };
  },
);
