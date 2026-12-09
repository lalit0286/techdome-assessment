import { BED_CATEGORIES } from "@/lib/config";
import { markCache } from "@/server/lib/cache";
import { today } from "@/server/lib/clock";
import { ALL_ROLES, route } from "@/server/lib/http";
import { doctorList, holidayList, listPackages } from "@/server/services/masters";

export const GET = route({ roles: ALL_ROLES }, async ({ headers }) => {
  const [d, p, h] = await Promise.all([doctorList(), listPackages(), holidayList()]);
  markCache(headers, d.hit && p.hit && h.hit);
  return { today: today(), doctors: d.value, packages: p.value, holidays: h.value, bedCategories: BED_CATEGORIES };
});
