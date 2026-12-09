import { id, route } from "@/server/lib/http";
import { saveBill } from "@/server/services/billing";

/** Assigns OP/<FY>/<NNNN> inside one transaction. Unique and gapless under concurrent saves. */
export const POST = route({ roles: ["BILLING"] }, async ({ params, user }) => saveBill(id(params.id), user.id));
