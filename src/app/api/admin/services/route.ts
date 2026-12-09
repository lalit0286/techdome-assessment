import { route } from "@/server/lib/http";
import { createService, listServicesAdmin } from "@/server/services/masters";
import { zService } from "./schema";

export const GET = route({ roles: ["ADMIN"] }, async () => ({ services: await listServicesAdmin() }));
export const POST = route({ roles: ["ADMIN"], body: zService }, async ({ body, user }) => ({ service: await createService(body, user.id) }));
