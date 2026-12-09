import { route } from "@/server/lib/http";
import { dashboard } from "@/server/services/counselor";

export const GET = route({ roles: ["COUNSELOR", "ADMIN"] }, async () => dashboard());
