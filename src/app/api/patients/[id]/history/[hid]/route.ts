import { id, route } from "@/server/lib/http";
import { removeHistory } from "@/server/services/patients";

export const DELETE = route({ roles: ["OPTOMETRIST", "DOCTOR"] }, async ({ params, user }) => {
  await removeHistory(id(params.id), id(params.hid), user.id);
  return { ok: true };
});
