import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

let poolInstance: Pool | null = null;
let migrationPromise: Promise<void> | null = null;

export function getDatabaseUrl(): string | undefined {
  return process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || undefined;
}

export function hasDurableDatabase(): boolean {
  return Boolean(getDatabaseUrl());
}

export function getPool(): Pool {
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    throw new Error("DATABASE_URL (or POSTGRES_URL) is not configured.");
  }
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 15_000,
    });
  }
  return poolInstance;
}

export async function ensureMigrationsRun(customPool?: Pool): Promise<void> {
  if (migrationPromise && !customPool) {
    return migrationPromise;
  }
  const run = async () => {
    const pool = customPool ?? getPool();
    const sqlPath = path.resolve(process.cwd(), "migrations/001_init.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");
    await pool.query(sql);
  };
  if (customPool) {
    return run();
  }
  migrationPromise = run().catch((err) => {
    migrationPromise = null;
    throw err;
  });
  return migrationPromise;
}

export async function resetDbPoolForTests(): Promise<void> {
  migrationPromise = null;
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
