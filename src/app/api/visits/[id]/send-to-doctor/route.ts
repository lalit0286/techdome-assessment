import { id, route } from "@/server/lib/http";
import { sendToDoctor } from "@/server/services/clinical";

export const POST = route({ roles: ["OPTOMETRIST"] }, async ({ params, user }) => ({ visit: await sendToDoctor(id(params.id), user.id) }));
