import { ALL_ROLES, id, route } from "@/server/lib/http";
import { getPatient } from "@/server/services/patients";
import { visitsForPatient } from "@/server/services/visits";

export const GET = route({ roles: ALL_ROLES }, async ({ params }) => {
  const p = await getPatient(id(params.id));
  return { patient: p, visits: await visitsForPatient(p.id) };
});
