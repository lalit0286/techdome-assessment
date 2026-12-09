import { id, route } from "@/server/lib/http";
import { addPackage } from "@/server/services/billing";

export const POST = route({ roles: ["BILLING"] }, async ({ params, user }) => addPackage(id(params.id), user.id));
