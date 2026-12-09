import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { PrismaClient, UserRole } from "@/generated/prisma/client";
import {
  invalidateUserSessionsCache,
  isRuntimeCacheEnabled,
  runtimeCacheGet,
  scheduleRuntimeCacheSet,
  userSessionsCacheTag,
} from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { cleanEnvString } from "@/server/env";

export const SESSION_COOKIE_NAME = "kue_session";
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // Renew when <15 days remain
const SESSION_CACHE_TTL_MS = 60_000; // Coalesce concurrent media/RSC session lookups across navigations
const SESSION_RUNTIME_CACHE_TTL_S = 60;
const MAX_SESSION_CACHE_ENTRIES = 500;

interface CachedSessionEntry {
  user: AuthSessionUser;
  expiresAtMs: number;
  cachedUntilMs: number;
}

const sessionValidationCache = new Map<string, CachedSessionEntry>();
const inFlightSessionValidations = new Map<
  string,
  Promise<{ user: AuthSessionUser; renewedExpiresAt: Date | null } | null>
>();

function setCachedSession(tokenHash: string, entry: CachedSessionEntry): void {
  if (
    sessionValidationCache.size >= MAX_SESSION_CACHE_ENTRIES &&
    !sessionValidationCache.has(tokenHash)
  ) {
    const oldestKey = sessionValidationCache.keys().next().value;
    if (oldestKey) {
      sessionValidationCache.delete(oldestKey);
    }
  }
  sessionValidationCache.set(tokenHash, entry);
}

function evictLocalCachedSessionsForUser(userId: string): void {
  for (const [tokenHash, entry] of sessionValidationCache) {
    if (entry.user.id === userId) {
      sessionValidationCache.delete(tokenHash);
    }
  }
}

export async function invalidateUserSessionCaches(userId: string): Promise<void> {
  evictLocalCachedSessionsForUser(userId);
  await invalidateUserSessionsCache(userId);
}

export function evictCachedSessionsForUser(userId: string): void {
  evictLocalCachedSessionsForUser(userId);
  void invalidateUserSessionsCache(userId);
}

export function clearSessionValidationCache(): void {
  sessionValidationCache.clear();
  inFlightSessionValidations.clear();
}

export interface AuthSessionUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  sessionId: string;
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function shouldUseSecureCookie(): boolean {
  const raw = cleanEnvString(process.env.COOKIE_SECURE)?.toLowerCase();
  if (raw === "false") {
    return false;
  }
  if (raw === "true") {
    return true;
  }
  return process.env.NODE_ENV === "production";
}

export async function createSessionRecord(
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  db: PrismaClient = getDb(),
): Promise<{ rawToken: string; sessionId: string; expiresAt: Date }> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  const created = await db.session.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      ipAddress: meta.ipAddress?.slice(0, 100) ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
    select: { id: true },
  });

  // Opportunistic cleanup of expired sessions
  void db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);

  return { rawToken, sessionId: created.id, expiresAt };
}

export async function setSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    expires: new Date(0),
  });
}

export async function validateSessionToken(
  rawToken: string,
  db: PrismaClient = getDb(),
): Promise<{ user: AuthSessionUser; renewedExpiresAt: Date | null } | null> {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const useMemoryCache = process.env.NODE_ENV !== "test" && db === getDb();

  if (useMemoryCache) {
    const now = Date.now();
    const cached = sessionValidationCache.get(tokenHash);
    if (cached) {
      if (cached.cachedUntilMs > now && cached.expiresAtMs > now) {
        return { user: cached.user, renewedExpiresAt: null };
      }
      sessionValidationCache.delete(tokenHash);
    }

    const inFlight = inFlightSessionValidations.get(tokenHash);
    if (inFlight) {
      return inFlight;
    }
  }

  const runValidation = async (): Promise<{
    user: AuthSessionUser;
    renewedExpiresAt: Date | null;
  } | null> => {
    const canUseRuntimeCache = useMemoryCache && isRuntimeCacheEnabled();
    const runtimeKey = `session:${tokenHash}`;
    if (canUseRuntimeCache) {
      const runtimeCached = await runtimeCacheGet<{ user: AuthSessionUser; expiresAtMs: number }>(
        runtimeKey,
      );
      if (runtimeCached && runtimeCached.expiresAtMs > Date.now()) {
        setCachedSession(tokenHash, {
          user: runtimeCached.user,
          expiresAtMs: runtimeCached.expiresAtMs,
          cachedUntilMs: Date.now() + SESSION_CACHE_TTL_MS,
        });
        return { user: runtimeCached.user, renewedExpiresAt: null };
      }
    }

    const session = await db.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            email: true,
            role: true,
            isActive: true,
          },
        },
      },
    });

    if (!session) {
      return null;
    }

    const now = Date.now();
    if (session.expiresAt.getTime() <= now || !session.user.isActive) {
      await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return null;
    }

    let renewedExpiresAt: Date | null = null;
    if (session.expiresAt.getTime() - now < SESSION_RENEW_THRESHOLD_MS) {
      renewedExpiresAt = new Date(now + SESSION_DURATION_MS);
      await db.session
        .update({
          where: { id: session.id },
          data: { expiresAt: renewedExpiresAt, lastSeenAt: new Date(now) },
        })
        .catch(() => undefined);
    }

    const user: AuthSessionUser = {
      id: session.user.id,
      username: session.user.username,
      email: session.user.email,
      role: session.user.role,
      sessionId: session.id,
    };

    if (useMemoryCache) {
      const expiresAtMs = (renewedExpiresAt ?? session.expiresAt).getTime();
      setCachedSession(tokenHash, {
        user,
        expiresAtMs,
        cachedUntilMs: now + SESSION_CACHE_TTL_MS,
      });
      if (canUseRuntimeCache) {
        scheduleRuntimeCacheSet(
          runtimeKey,
          { user, expiresAtMs },
          {
            ttl: SESSION_RUNTIME_CACHE_TTL_S,
            tags: [userSessionsCacheTag(user.id)],
            name: "session-validation",
          },
        );
      }
    }

    return { user, renewedExpiresAt };
  };

  if (!useMemoryCache) {
    return runValidation();
  }

  const validationPromise = runValidation().finally(() => {
    inFlightSessionValidations.delete(tokenHash);
  });
  inFlightSessionValidations.set(tokenHash, validationPromise);
  return validationPromise;
}

export async function invalidateCurrentSession(db: PrismaClient = getDb()): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    const cachedUserId = sessionValidationCache.get(tokenHash)?.user.id;
    sessionValidationCache.delete(tokenHash);
    inFlightSessionValidations.delete(tokenHash);
    const existing = await db.session.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    await db.session.deleteMany({ where: { tokenHash } }).catch(() => undefined);
    const targetUserId = existing?.userId ?? cachedUserId;
    if (targetUserId) {
      await invalidateUserSessionsCache(targetUserId);
    }
  }
  await clearSessionCookie();
}

export async function invalidateAllUserSessions(
  userId: string,
  options: { exceptSessionId?: string; db?: PrismaClient } = {},
): Promise<void> {
  const db = options.db ?? getDb();
  await db.session.deleteMany({
    where: {
      userId,
      ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}),
    },
  });
  await invalidateUserSessionCaches(userId);
}
