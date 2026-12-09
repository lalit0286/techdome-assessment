import { route } from "@/server/lib/http";
import { billingWorklist } from "@/server/services/billing";

export const GET = route({ roles: ["BILLING"] }, async () => ({ visits: await billingWorklist() }));
