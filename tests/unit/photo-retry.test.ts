import { describe, expect, it } from "vitest";
import {
  computeNextPhotoAttemptAt,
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
});
