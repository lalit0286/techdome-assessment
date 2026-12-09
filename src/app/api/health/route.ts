import { sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { cacheMode } from "@/server/lib/cache";
import { route } from "@/server/lib/http";

export const GET = route({ roles: [], public: true }, async () => {
  await getDb().execute(sql`select 1`);
  return { ok: true, cache: cacheMode(), time: new Date().toISOString() };
});
