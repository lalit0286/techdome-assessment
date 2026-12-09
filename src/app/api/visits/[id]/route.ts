import { ALL_ROLES, id, route } from "@/server/lib/http";
import { getVisitFull } from "@/server/services/visits";

export const GET = route({ roles: ALL_ROLES }, async ({ params }) => getVisitFull(id(params.id)));
