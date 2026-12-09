import { ALL_ROLES, route } from "@/server/lib/http";

export const GET = route({ roles: ALL_ROLES }, async ({ user }) => ({ user }));
