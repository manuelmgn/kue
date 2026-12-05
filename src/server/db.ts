import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/server/env";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

const LEGACY_PG_SSL_MODES = new Set(["prefer", "require", "verify-ca"]);

/**
 * Normalizes legacy PostgreSQL `sslmode` values (`prefer`, `require`, `verify-ca`) to
 * explicit `verify-full` unless `uselibpqcompat` is set. Preserves `pg` v8's strict TLS
 * verification semantics and silences `pg-connection-string` deprecation warnings from
 * provider-injected URLs (Neon, Prisma Postgres, Supabase).
 */
export function normalizePostgresConnectionString(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    if (parsed.searchParams.has("uselibpqcompat")) {
      return connectionString;
    }
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode && LEGACY_PG_SSL_MODES.has(sslMode)) {
      parsed.searchParams.set("sslmode", "verify-full");
      return parsed.toString();
    }
    return connectionString;
  } catch {
    return connectionString;
  }
}

function createPrismaClient(): PrismaClient {
  const { DATABASE_URL, DATABASE_URL_POOLED } = getEnv();
  const runtimeUrl = DATABASE_URL_POOLED ?? DATABASE_URL;

  if (runtimeUrl.startsWith("postgresql://") || runtimeUrl.startsWith("postgres://")) {
    // Avoid PostgreSQL startup parameters (statement_timeout, application_name) that
    // Prisma Postgres / PgBouncer proxies reject during handshake; use client-side query_timeout.
    const pool = new Pool({
      connectionString: normalizePostgresConnectionString(runtimeUrl),
      max: 10,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
      query_timeout: 15_000,
    });
    attachDatabasePool(pool);
    const adapter = new PrismaPg(pool);
    return new PrismaClient({ adapter });
  }

  const adapter = new PrismaBetterSqlite3({ url: runtimeUrl });
  return new PrismaClient({ adapter });
}

export function getDb(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createPrismaClient();
  }
  return globalForPrisma.prisma;
}
