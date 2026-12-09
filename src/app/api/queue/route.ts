import { ALL_ROLES, route } from "@/server/lib/http";
import { queue } from "@/server/services/visits";

export const GET = route({ roles: ALL_ROLES }, async ({ query }) => queue(query.get("date") ?? undefined));
