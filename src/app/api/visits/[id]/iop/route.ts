import { id, route } from "@/server/lib/http";
import { addIop } from "@/server/services/clinical";
import { zIop } from "./schema";

export const POST = route({ roles: ["OPTOMETRIST"], body: zIop }, async ({ params, body, user }) => ({ iop: await addIop(id(params.id), body, user.id) }));
