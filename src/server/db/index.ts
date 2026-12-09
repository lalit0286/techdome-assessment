import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
/** A transaction handle has the same query API as the db. */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;

const g = globalThis as unknown as { __eyePool?: Pool; __eyeDb?: DB };

function makePool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return new Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    ssl: /sslmode=require|neon\.tech/.test(url) ? { rejectUnauthorized: false } : undefined,
  });
}

export function getPool(): Pool {
  if (!g.__eyePool) g.__eyePool = makePool();
  return g.__eyePool;
}

export function getDb(): DB {
  if (!g.__eyeDb) g.__eyeDb = drizzle(getPool(), { schema });
  return g.__eyeDb;
}

export { schema };
