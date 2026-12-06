import { describe, expect, it } from "vitest";
import {
  computeNextPhotoAttemptAt,
  computeNextPhotoRefreshAt,
  isPhotoRefreshDue,
  oneYearBeforeUtc,
  startOfNextUtcDay,
  startOfNextUtcMonth,
} from "@/domain/photo-retry";

describe("domain/photo-retry", () => {
  it("retries the first miss at the start of the next UTC day", () => {
    const now = new Date("2027-03-10T15:42:00.000Z");
    expect(startOfNextUtcDay(now).toISOString()).toBe("2027-03-11T00:00:00.000Z");
    expect(computeNextPhotoAttemptAt(1, now).toISOString()).toBe("2027-03-11T00:00:00.000Z");
    expect(computeNextPhotoAttemptAt(0, now).toISOString()).toBe("2027-03-11T00:00:00.000Z");
  });

  it("postpones the second and later misses to the first day of next month", () => {
    const now = new Date("2027-03-10T15:42:00.000Z");
    expect(startOfNextUtcMonth(now).toISOString()).toBe("2027-04-01T00:00:00.000Z");
    expect(computeNextPhotoAttemptAt(2, now).toISOString()).toBe("2027-04-01T00:00:00.000Z");
    expect(computeNextPhotoAttemptAt(7, now).toISOString()).toBe("2027-04-01T00:00:00.000Z");
  });

  it("handles month and year boundaries", () => {
    expect(startOfNextUtcDay(new Date("2027-01-31T23:59:59.000Z")).toISOString()).toBe(
      "2027-02-01T00:00:00.000Z",
    );
    expect(computeNextPhotoAttemptAt(2, new Date("2027-12-20T10:00:00.000Z")).toISOString()).toBe(
      "2028-01-01T00:00:00.000Z",
    );
  });

  it("schedules existing photo refreshes 1 year later and handles leap days safely", () => {
    expect(computeNextPhotoRefreshAt(new Date("2027-03-10T15:42:00.000Z")).toISOString()).toBe(
      "2028-03-10T15:42:00.000Z",
    );
    expect(computeNextPhotoRefreshAt(new Date("2028-02-29T12:00:00.000Z")).toISOString()).toBe(
      "2029-03-01T12:00:00.000Z",
    );
    expect(oneYearBeforeUtc(new Date("2028-02-29T12:00:00.000Z")).toISOString()).toBe(
      "2027-02-28T12:00:00.000Z",
    );
  });

  it("determines whether an existing photo is due for its annual refresh", () => {
    const now = new Date("2028-03-10T15:42:00.000Z");

    expect(
      isPhotoRefreshDue(
        {
          imagePath: null,
          imageLocked: false,
          photoNextAttemptAt: new Date("2027-01-01T00:00:00Z"),
        },
        now,
      ),
    ).toBe(false);
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: true,
          photoNextAttemptAt: new Date("2027-01-01T00:00:00Z"),
        },
        now,
      ),
    ).toBe(false);
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: false,
          photoNextAttemptAt: new Date("2028-03-10T15:42:01.000Z"),
        },
        now,
      ),
    ).toBe(false);
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: false,
          photoNextAttemptAt: new Date("2028-03-10T15:42:00.000Z"),
        },
        now,
      ),
    ).toBe(true);
    // Legacy artists with no photoNextAttemptAt fall back to syncedAt + 1 year.
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: false,
          photoNextAttemptAt: null,
          syncedAt: new Date("2027-03-11T00:00:00.000Z"),
        },
        now,
      ),
    ).toBe(false);
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: false,
          photoNextAttemptAt: null,
          syncedAt: new Date("2027-03-10T15:42:00.000Z"),
        },
        now,
      ),
    ).toBe(true);
    expect(
      isPhotoRefreshDue(
        {
          imagePath: "artists/a.webp",
          imageLocked: false,
          photoNextAttemptAt: null,
          syncedAt: null,
        },
        now,
      ),
    ).toBe(false);
  });
});
