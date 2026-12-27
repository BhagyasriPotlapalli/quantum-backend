import { readFileSync } from "node:fs";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../models/index.js";
import { type AppEnv, loadEnv } from "./env.js";

export type Database = NodePgDatabase<typeof schema>;

export const env: AppEnv = loadEnv();

function buildSslConfig(cfg: AppEnv): pg.PoolConfig["ssl"] {
  if (cfg.DB_SSL_MODE === "disable") return false;
  if (cfg.DB_SSL_MODE === "require") return { rejectUnauthorized: false };
  return {
    rejectUnauthorized: true,
    ...(cfg.DB_SSL_CA_PATH ? { ca: readFileSync(cfg.DB_SSL_CA_PATH, "utf8") } : {}),
  };
}

/**
 * Shared PostgreSQL pool + Drizzle ORM instance.
 * Works identically with Neon PostgreSQL (present) and AWS RDS PostgreSQL (production).
 */
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL || undefined,
  min: env.DB_POOL_MIN,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
  ssl: buildSslConfig(env),
  application_name: "quantam-puls-api",
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
});

// Prevent process crashes when Neon serverless (or AWS RDS failover) closes an idle pooled socket
pool.on("error", (err) => {
  console.warn("[db] Idle PostgreSQL client error:", err.message);
});

export const db: Database = drizzle(pool, { schema });

export async function pingDatabase(timeoutMs = env.DB_CONNECT_TIMEOUT_MS): Promise<boolean> {
  if (!env.DATABASE_URL) return false;
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("DB ping timeout")), timeoutMs);
    });
    await Promise.race([pool.query("SELECT 1"), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function closeDatabase(): Promise<void> {
  await pool.end();
}
