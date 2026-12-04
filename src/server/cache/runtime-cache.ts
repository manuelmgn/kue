import { getCache, type RuntimeCache, waitUntil } from "@vercel/functions";

export const CATALOG_CACHE_TAG = "catalog";

export function editionCacheTag(brandSlug: string, year: number): string {
  return `edition:${brandSlug}:${year}`;
}

export function userSessionsCacheTag(userId: string): string {
  return `user:${userId}:sessions`;
}

export function userEditionsCacheTag(userId: string): string {
  return `user:${userId}:editions`;
}

export function userLineupCacheTag(userId: string): string {
  return `user:${userId}:lineup`;
}

export function userBadgesCacheTag(userId: string): string {
  return `user:${userId}:badges`;
}

export function artistCacheTag(artistId: string): string {
  return `artist:${artistId}`;
}

export function isRuntimeCacheEnabled(): boolean {
  return Boolean(process.env.VERCEL) && process.env.NODE_ENV !== "test";
}

let cachedInstance: RuntimeCache | null = null;

function getRuntimeCache(): RuntimeCache | null {
  if (!isRuntimeCacheEnabled()) {
    return null;
  }
  if (!cachedInstance) {
    cachedInstance = getCache({ namespace: "kue" });
  }
  return cachedInstance;
}

export async function runtimeCacheGet<T>(key: string): Promise<T | null> {
  const cache = getRuntimeCache();
  if (!cache) {
    return null;
  }
  try {
    const value = await cache.get(key);
    return value === null || value === undefined ? null : (value as T);
  } catch {
    return null;
  }
}

export async function runtimeCacheSet(
  key: string,
  value: unknown,
  options: { ttl: number; tags?: string[]; name?: string },
): Promise<void> {
  const cache = getRuntimeCache();
  if (!cache) {
    return;
  }
  try {
    await cache.set(key, value, {
      ttl: options.ttl,
      ...(options.tags ? { tags: options.tags } : {}),
      ...(options.name ? { name: options.name } : {}),
    });
  } catch {
    // Fail-open: cache write errors must never break requests
  }
}

/**
 * Schedules a non-blocking Runtime Cache write via Vercel's `waitUntil` so the response
 * is never delayed and the write still completes before Fluid Compute freezes the instance.
 */
export function scheduleRuntimeCacheSet(
  key: string,
  value: unknown,
  options: { ttl: number; tags?: string[]; name?: string },
): void {
  if (!isRuntimeCacheEnabled()) {
    return;
  }
  const writePromise = runtimeCacheSet(key, value, options);
  try {
    waitUntil(writePromise);
  } catch {
    void writePromise;
  }
}

export async function runtimeCacheExpireTag(tags: string | string[]): Promise<void> {
  const cache = getRuntimeCache();
  if (!cache) {
    return;
  }
  try {
    await cache.expireTag(tags);
  } catch {
    // Fail-open: cache invalidation errors must never break mutations
  }
}

export async function invalidateCatalogCache(extraTags: string[] = []): Promise<void> {
  const tags = extraTags.length > 0 ? [CATALOG_CACHE_TAG, ...extraTags] : CATALOG_CACHE_TAG;
  await runtimeCacheExpireTag(tags);
}

export async function invalidateUserLineupCache(
  userId: string,
  extraTags: string[] = [],
): Promise<void> {
  const tags = [userLineupCacheTag(userId), ...extraTags];
  await runtimeCacheExpireTag(tags);
}

export async function invalidateUserEditionsCache(userId: string): Promise<void> {
  await runtimeCacheExpireTag([userEditionsCacheTag(userId), CATALOG_CACHE_TAG]);
}

export async function invalidateUserBadgesCache(userIds: string | string[]): Promise<void> {
  const list = Array.isArray(userIds) ? userIds : [userIds];
  if (list.length === 0) return;
  await runtimeCacheExpireTag(list.map(userBadgesCacheTag));
}

export async function invalidateUserSessionsCache(userId: string): Promise<void> {
  await runtimeCacheExpireTag(userSessionsCacheTag(userId));
}
