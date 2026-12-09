import { id, route } from "@/server/lib/http";
import { getInvestigations } from "@/server/services/billing";

export const POST = route({ roles: ["BILLING"] }, async ({ params, user }) => getInvestigations(id(params.id), user.id));
