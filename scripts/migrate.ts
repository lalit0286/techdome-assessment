import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb, getPool } from "../src/server/db";

await migrate(getDb(), { migrationsFolder: "./drizzle" });
console.log("migrations applied");
await getPool().end();
