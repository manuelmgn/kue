/**
 * In-memory sliding-window rate limiting for auth and other sensitive actions.
 *
 * Known limitation: buckets live in the Node.js process, so limits are per
 * server instance. On multi-instance deployments (e.g. serverless with N
 * concurrent regions/instances) an attacker gets N times the configured
 * budget and instances do not share state. The practical fix requires a
 * shared store (Upstash Redis, Vercel Runtime Cache, or a DB-backed counter);
 * it was deliberately not implemented here because no shared store is
 * provisioned in this project yet. For single-instance deployments (the
 * current target) the in-memory limiter is correct and adequate.
 */
export interface AuthRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(maxAttempts: number, windowMs: number, now: () => number = Date.now) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.now = now;
  }

  check(key: string): AuthRateLimitResult {
    const current = this.now();
    const bucket = this.buckets.get(key);
    if (!bucket) {
      return { allowed: true, retryAfterSeconds: 0 };
    }

    const cutoff = current - this.windowMs;
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
    if (bucket.timestamps.length === 0) {
      this.buckets.delete(key);
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (bucket.timestamps.length >= this.maxAttempts) {
      const oldest = bucket.timestamps[0] ?? current;
      const retryAfterMs = Math.max(1_000, oldest + this.windowMs - current);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1_000) };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  record(key: string): void {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const bucket = this.buckets.get(key);
    if (!bucket) {
      this.buckets.set(key, { timestamps: [current] });
    } else {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      bucket.timestamps.push(current);
    }

    // Prevent unbounded memory growth under spray attacks
    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets) {
        if (b.timestamps.every((ts) => ts <= cutoff)) {
          this.buckets.delete(k);
        }
      }
      if (this.buckets.size > 10_000) {
        const overflow = this.buckets.size - 10_000;
        let removed = 0;
        for (const keyToEvict of this.buckets.keys()) {
          this.buckets.delete(keyToEvict);
          removed += 1;
          if (removed >= overflow) {
            break;
          }
        }
      }
    }
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

const globalForAuthLimiter = globalThis as typeof globalThis & {
  kueLoginLimiter?: SlidingWindowRateLimiter;
  kueAccountLoginLimiter?: SlidingWindowRateLimiter;
  kueRegisterLimiter?: SlidingWindowRateLimiter;
  kueAvatarLimiter?: SlidingWindowRateLimiter;
  kueFriendActionLimiter?: SlidingWindowRateLimiter;
  kuePasswordChangeLimiter?: SlidingWindowRateLimiter;
  kueTestPushLimiter?: SlidingWindowRateLimiter;
  kueFeedbackLimiter?: SlidingWindowRateLimiter;
};

export function getLoginRateLimiter(): SlidingWindowRateLimiter {
  // 8 failed attempts per 15 minutes (per IP + account/IP)
  globalForAuthLimiter.kueLoginLimiter ??= new SlidingWindowRateLimiter(8, 15 * 60 * 1000);
  return globalForAuthLimiter.kueLoginLimiter;
}

export function getAccountLoginRateLimiter(): SlidingWindowRateLimiter {
  // 20 failed attempts per 15 minutes per account regardless of IP
  globalForAuthLimiter.kueAccountLoginLimiter ??= new SlidingWindowRateLimiter(20, 15 * 60 * 1000);
  return globalForAuthLimiter.kueAccountLoginLimiter;
}

export function getRegisterRateLimiter(): SlidingWindowRateLimiter {
  // 5 registrations per hour per IP
  globalForAuthLimiter.kueRegisterLimiter ??= new SlidingWindowRateLimiter(5, 60 * 60 * 1000);
  return globalForAuthLimiter.kueRegisterLimiter;
}

export function getAvatarUploadRateLimiter(): SlidingWindowRateLimiter {
  // 6 avatar uploads per 15 minutes per user
  globalForAuthLimiter.kueAvatarLimiter ??= new SlidingWindowRateLimiter(6, 15 * 60 * 1000);
  return globalForAuthLimiter.kueAvatarLimiter;
}

export function getFriendActionRateLimiter(): SlidingWindowRateLimiter {
  // 30 friend requests per 15 minutes per user
  globalForAuthLimiter.kueFriendActionLimiter ??= new SlidingWindowRateLimiter(30, 15 * 60 * 1000);
  return globalForAuthLimiter.kueFriendActionLimiter;
}

export function getPasswordChangeRateLimiter(): SlidingWindowRateLimiter {
  // 8 failed password-change attempts per 15 minutes per user
  globalForAuthLimiter.kuePasswordChangeLimiter ??= new SlidingWindowRateLimiter(8, 15 * 60 * 1000);
  return globalForAuthLimiter.kuePasswordChangeLimiter;
}

export function getTestPushRateLimiter(): SlidingWindowRateLimiter {
  // 6 test push sends per 60 seconds per user
  globalForAuthLimiter.kueTestPushLimiter ??= new SlidingWindowRateLimiter(6, 60 * 1000);
  return globalForAuthLimiter.kueTestPushLimiter;
}

export function getFeedbackRateLimiter(): SlidingWindowRateLimiter {
  // 5 feedback submissions per 15 minutes per user
  globalForAuthLimiter.kueFeedbackLimiter ??= new SlidingWindowRateLimiter(5, 15 * 60 * 1000);
  return globalForAuthLimiter.kueFeedbackLimiter;
}

function pickRightmostIp(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }
  const parts = headerValue
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.at(-1) ?? null;
}

export function extractClientIp(headerStore: { get(name: string): string | null }): string {
  return (
    pickRightmostIp(headerStore.get("x-vercel-forwarded-for")) ??
    headerStore.get("x-real-ip")?.trim() ??
    pickRightmostIp(headerStore.get("x-forwarded-for")) ??
    "local"
  );
}
