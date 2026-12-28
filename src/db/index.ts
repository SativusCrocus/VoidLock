import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL || "postgresql://localhost:1/disabled";

// Reuse pool across Next.js hot reloads in development
const globalForDb = globalThis as unknown as {
  __voidlockPool?: Pool;
};

export const pool =
  globalForDb.__voidlockPool ??
  new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__voidlockPool = pool;
}

export const db = drizzle(pool, { schema });
export type Database = typeof db;
