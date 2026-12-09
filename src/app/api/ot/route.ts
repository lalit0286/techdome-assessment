import { route } from "@/server/lib/http";
import { badRequest } from "@/server/lib/errors";
import { otSlotsTaken } from "@/server/services/counselor";

export const GET = route({ roles: ["COUNSELOR", "DOCTOR", "ADMIN"] }, async ({ query }) => {
  const d = query.get("date");
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw badRequest("date=YYYY-MM-DD required");
  return { date: d, taken: await otSlotsTaken(d) };
});
