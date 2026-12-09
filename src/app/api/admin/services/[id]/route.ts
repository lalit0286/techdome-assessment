import { id, route } from "@/server/lib/http";
import { updateService } from "@/server/services/masters";
import { zService } from "../schema";

export const PUT = route({ roles: ["ADMIN"], body: zService }, async ({ params, body, user }) => ({ service: await updateService(id(params.id), body, user.id) }));
