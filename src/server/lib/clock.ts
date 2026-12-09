import { todayIn } from "@/lib/calc";

export const APP_TZ = process.env.APP_TZ || "Asia/Kolkata";

/** "Today" in the clinic timezone. Tests may pin it with APP_TODAY=YYYY-MM-DD. */
export function today(): string {
  return process.env.APP_TODAY || todayIn(APP_TZ);
}
