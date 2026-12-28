import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../shared/schema.js";
import { db } from "./db.js";
import { scheduledRelayPoolOptions } from "./scheduled-relay-pool-options.js";

let dedicated: typeof db | undefined;
let configuredUrl: string | undefined;

// Only the scheduled relay invokes this lazy accessor. Other service paths
// retain db and any session-level lock/connection semantics. No named prepared
// statements are used in scheduled relay operations.
export function scheduledRelayDatabase(): typeof db {
  const primary = process.env.DATABASE_URL ?? process.env.POSTGRES_URL
    ?? process.env.POSTGRES_PRISMA_URL ?? process.env.POSTGRES_URL_NON_POOLING;
  const options = scheduledRelayPoolOptions(primary, process.env.BC_RELAY_TRANSACTION_DATABASE_URL);
  if (!options) return db;
  if (dedicated && configuredUrl !== options.connectionString) {
    throw new Error("Scheduled Brain Coach transaction pool configuration changed; restart required");
  }
  if (!dedicated) {
    const pool = new pg.Pool(options);
    pool.on("error", () => console.warn("[brain-coach-relay] idle transaction pool connection failed"));
    dedicated = drizzle(pool, { schema });
    configuredUrl = options.connectionString;
  }
  return dedicated;
}
