import { describe, expect, it } from "vitest";
import { extractClientIp, SlidingWindowRateLimiter } from "@/server/auth/rate-limit";

describe("SlidingWindowRateLimiter", () => {
  it("blocks after maxAttempts within the window and recovers after window expiry or reset", () => {
    let clock = 100_000;
    const limiter = new SlidingWindowRateLimiter(3, 60_000, () => clock);

    expect(limiter.check("ip:1").allowed).toBe(true);
    limiter.record("ip:1");
    limiter.record("ip:1");
    expect(limiter.check("ip:1").allowed).toBe(true);

    limiter.record("ip:1");
    const blocked = limiter.check("ip:1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);

    // Other keys remain unaffected
    expect(limiter.check("ip:2").allowed).toBe(true);

    // Advance clock past window
    clock += 61_000;
    expect(limiter.check("ip:1").allowed).toBe(true);

    // Manual reset clears immediately
    limiter.record("ip:1");
    limiter.record("ip:1");
    limiter.record("ip:1");
    expect(limiter.check("ip:1").allowed).toBe(false);
    limiter.reset("ip:1");
    expect(limiter.check("ip:1").allowed).toBe(true);
  });

  it("evicts oldest keys when exceeding max cap and extracts trusted rightmost client IP", () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    limiter.record("k0");
    limiter.record("k0");
    expect(limiter.check("k0").allowed).toBe(false);
    for (let i = 1; i <= 10_005; i += 1) {
      limiter.record(`k${i}`);
    }

    // k0 should have been evicted once unique keys exceeded 10,000
    expect(limiter.check("k0").allowed).toBe(true);

    const xffHeaders = new Headers({
      "x-forwarded-for": "198.51.100.1, 203.0.113.9",
    });
    expect(extractClientIp(xffHeaders)).toBe("203.0.113.9");

    const vercelHeaders = new Headers({
      "x-vercel-forwarded-for": "203.0.113.1, 198.51.100.2",
      "x-forwarded-for": "10.0.0.1",
    });
    expect(extractClientIp(vercelHeaders)).toBe("198.51.100.2");
  });
});
