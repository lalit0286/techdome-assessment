import { id, route } from "@/server/lib/http";
import { removeOrder } from "@/server/services/clinical";

export const DELETE = route({ roles: ["DOCTOR"] }, async ({ params, user }) => {
  await removeOrder(id(params.id), id(params.oid), user.id);
  return { ok: true };
});
