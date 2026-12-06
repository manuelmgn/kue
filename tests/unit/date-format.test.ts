import { describe, expect, it } from "vitest";
import {
  formatCompactDateRange,
  formatDateRange,
  formatDateTime,
  formatShortDate,
  formatShortDateTime,
} from "@/domain/date-format";

describe("formatDateRange", () => {
  it("formats same-year ranges as dd/mm – dd/mm/aaaa", () => {
    expect(formatDateRange("2027-04-09", "2027-04-11", 2027)).toBe("09/04 – 11/04/2027");
    expect(
      formatDateRange(
        new Date("2026-07-02T00:00:00.000Z"),
        new Date("2026-07-05T00:00:00.000Z"),
        2026,
      ),
    ).toBe("02/07 – 05/07/2026");
  });

  it("formats cross-year ranges as dd/mm/aaaa – dd/mm/aaaa", () => {
    expect(formatDateRange("2026-12-30", "2027-01-02", 2026)).toBe("30/12/2026 – 02/01/2027");
  });

  it("formats single dates and identical start/end dates as dd/mm/aaaa", () => {
    expect(formatDateRange("2027-04-09", "2027-04-09", 2027)).toBe("09/04/2027");
    expect(formatDateRange("2027-04-09", null, 2027)).toBe("09/04/2027");
    expect(formatDateRange(null, "2027-04-11", 2027)).toBe("11/04/2027");
  });

  it("falls back to year when both dates are missing or invalid", () => {
    expect(formatDateRange(null, null, 2027)).toBe("2027");
    expect(formatDateRange("invalid", null, 2027)).toBe("2027");
  });
});

describe("formatCompactDateRange", () => {
  it("formats ranges as dd/mm – dd/mm", () => {
    expect(formatCompactDateRange("2027-04-09", "2027-04-11", 2027)).toBe("09/04 – 11/04");
    expect(
      formatCompactDateRange(
        new Date("2026-12-06T00:00:00.000Z"),
        new Date("2026-12-08T00:00:00.000Z"),
        2026,
      ),
    ).toBe("06/12 – 08/12");
  });

  it("formats single dates as dd/mm and falls back to year when undated", () => {
    expect(formatCompactDateRange("2026-12-06", null, 2026)).toBe("06/12");
    expect(formatCompactDateRange("2026-12-06", "2026-12-06", 2026)).toBe("06/12");
    expect(formatCompactDateRange(null, null, 2027)).toBe("2027");
  });
});

describe("timestamp formatters", () => {
  it("formats short dates as dd/mm with day before month", () => {
    const localDate = new Date(2026, 11, 6, 9, 5); // 06/12/2026 09:05 local
    expect(formatShortDate(localDate)).toBe("06/12");
    expect(formatShortDate(localDate.toISOString())).toBe("06/12");
    expect(formatShortDate("invalid")).toBe("");
    expect(formatShortDate(null)).toBe("");
  });

  it("formats short date-times as dd/mm, HH:mm", () => {
    const localDate = new Date(2026, 3, 9, 8, 7); // 09/04/2026 08:07 local
    expect(formatShortDateTime(localDate)).toBe("09/04, 08:07");
    expect(formatShortDateTime("invalid")).toBe("");
  });

  it("formats full date-times as dd/mm/aaaa, HH:mm", () => {
    const localDate = new Date(2027, 3, 9, 18, 45); // 09/04/2027 18:45 local
    expect(formatDateTime(localDate)).toBe("09/04/2027, 18:45");
    expect(formatDateTime("invalid")).toBe("");
    expect(formatDateTime(null)).toBe("");
  });
});
