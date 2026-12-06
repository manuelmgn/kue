import { describe, expect, it } from "vitest";
import { computeDaysUntil, isEditionPast, isPastDate } from "@/domain/festival-dates";

describe("isPastDate", () => {
  const today = "2026-12-01";

  it("prefers endDate when present", () => {
    expect(isPastDate("2026-11-20", "2026-11-25", 2026, today)).toBe(true);
    expect(isPastDate("2026-11-20", "2026-12-05", 2026, today)).toBe(false);
  });

  it("falls back to startDate when no endDate", () => {
    expect(isPastDate("2026-11-30", null, 2026, today)).toBe(true);
    expect(isPastDate("2026-12-01", null, 2026, today)).toBe(false);
  });

  it("falls back to year when no dates at all", () => {
    expect(isPastDate(null, null, 2025, today)).toBe(true);
    expect(isPastDate(null, null, 2026, today)).toBe(false);
    expect(isPastDate(null, null, 2027, today)).toBe(false);
  });
});

describe("computeDaysUntil", () => {
  it("returns remaining days for future dates", () => {
    expect(computeDaysUntil("2026-12-11", "2026-12-01")).toBe(10);
  });

  it("returns 0 for today and null for past dates", () => {
    expect(computeDaysUntil("2026-12-01", "2026-12-01")).toBe(0);
    expect(computeDaysUntil("2026-11-30", "2026-12-01")).toBeNull();
  });

  it("returns null for missing or invalid input", () => {
    expect(computeDaysUntil(null, "2026-12-01")).toBeNull();
    expect(computeDaysUntil("not-a-date", "2026-12-01")).toBeNull();
  });
});

describe("isEditionPast", () => {
  it("stays false on the final day and becomes true the next day", () => {
    const edition = {
      startDate: new Date("2026-07-10T00:00:00.000Z"),
      endDate: new Date("2026-07-12T00:00:00.000Z"),
      year: 2026,
    };
    expect(isEditionPast(edition, "2026-07-12")).toBe(false);
    expect(isEditionPast(edition, "2026-07-13")).toBe(true);
  });
});
