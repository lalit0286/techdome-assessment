import { id, route } from "@/server/lib/http";
import { removeDiagnosis } from "@/server/services/clinical";

export const DELETE = route({ roles: ["DOCTOR"] }, async ({ params, user }) => {
  await removeDiagnosis(id(params.id), id(params.did), user.id);
  return { ok: true };
});
