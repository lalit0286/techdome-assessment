import { id, route } from "@/server/lib/http";
import { removeAllergy } from "@/server/services/patients";

export const DELETE = route({ roles: ["OPTOMETRIST", "DOCTOR"] }, async ({ params, user }) => {
  await removeAllergy(id(params.id), id(params.aid), user.id);
  return { ok: true };
});
