import { id, route } from "@/server/lib/http";
import { signVisit } from "@/server/services/clinical";

/** Only a doctor signs. Blocked by an unresolved allergy clash; locks clinical data. */
export const POST = route({ roles: ["DOCTOR"] }, async ({ params, user }) => ({ visit: await signVisit(id(params.id), user.id) }));
