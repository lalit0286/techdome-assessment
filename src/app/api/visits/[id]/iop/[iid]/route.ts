import { id, route } from "@/server/lib/http";
import { removeIop, updateIop } from "@/server/services/clinical";
import { zIop } from "../schema";

export const PUT = route({ roles: ["OPTOMETRIST"], body: zIop }, async ({ params, body, user }) => ({
  iop: await updateIop(id(params.id), id(params.iid), body, user.id),
}));
export const DELETE = route({ roles: ["OPTOMETRIST"] }, async ({ params, user }) => {
  await removeIop(id(params.id), id(params.iid), user.id);
  return { ok: true };
});
