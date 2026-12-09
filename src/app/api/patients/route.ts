import { z } from "zod";
import { ALL_ROLES, route } from "@/server/lib/http";
import { zDate } from "@/server/lib/schemas";
import { registerPatient, searchPatients } from "@/server/services/patients";

export const GET = route({ roles: ALL_ROLES }, async ({ query }) => ({ patients: await searchPatients(query.get("q") ?? "") }));

export const POST = route(
  {
    roles: ["FRONT_OFFICE"],
    body: z.object({
      firstName: z.string().trim().min(1, "First name is required").max(60),
      lastName: z.string().trim().min(1, "Last name is required").max(60),
      gender: z.enum(["M", "F", "O"]),
      dob: zDate.nullable().optional(),
      age: z.number().int().min(0).max(130).nullable().optional(),
      mobile: z.string().regex(/^\d{10}$/, "Mobile must be 10 digits"),
      confirmDuplicate: z.boolean().optional(),
    }),
  },
  async ({ body, user }) => ({ patient: await registerPatient(body, user.id) }),
);
