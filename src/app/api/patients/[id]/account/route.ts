import { id, route } from "@/server/lib/http";
import { patientAccount } from "@/server/services/billing";

export const GET = route({ roles: ["BILLING", "FRONT_OFFICE", "COUNSELOR", "ADMIN"] }, async ({ params }) => patientAccount(id(params.id)));
