import { describe, expect, it } from "vitest";
import {
  entryDayMatchesContext,
  getLocalDateContext,
  minutesUntilSetTime,
  normalizeDayLabel,
  parseSetTimeMinutes,
} from "@/server/services/reminders";

describe("Concert set reminders", () => {
  const now = new Date("2026-07-11T20:40:00.000Z"); // Saturday 22:40 in Europe/Madrid
  const context = getLocalDateContext(now, "Europe/Madrid");

  it("resolves the local date, clock and localized weekday/month labels", () => {
    expect(context.isoDate).toBe("2026-07-11");
    expect(context.dayOfMonth).toBe(11);
    expect(context.minutes).toBe(22 * 60 + 40);
    expect(context.weekdayNames).toContain("sabado");
    expect(context.weekdayNames).toContain("saturday");
    expect(context.monthNames).toContain("julio");
    expect(context.monthNames).toContain("july");
  });

  it("normalizes accents, punctuation, and whitespace in lineup day labels", () => {
    expect(normalizeDayLabel("  SÁBADO 11  ")).toBe("sabado 11");
    expect(normalizeDayLabel("Sáb. 11/07")).toBe("sab 11 07");
  });

  it("matches free-form day labels against the active local day", () => {
    expect(entryDayMatchesContext("Sábado", context)).toBe(true);
    expect(entryDayMatchesContext("Saturday", context)).toBe(true);
    expect(entryDayMatchesContext("Sábado 11", context)).toBe(true);
    expect(entryDayMatchesContext("11 julio", context)).toBe(true);
    expect(entryDayMatchesContext("11 de julio", context)).toBe(true);

    expect(entryDayMatchesContext("Viernes", context)).toBe(false);
    expect(entryDayMatchesContext("Domingo 12", context)).toBe(false);
    expect(entryDayMatchesContext("11 junio", context)).toBe(false);
    expect(entryDayMatchesContext("11/06", context)).toBe(false);
    expect(entryDayMatchesContext("11/07", context)).toBe(true);
    expect(entryDayMatchesContext("Día 2", context, new Date("2026-07-10T00:00:00.000Z"))).toBe(
      true,
    );
    expect(entryDayMatchesContext("Día 1", context, new Date("2026-07-10T00:00:00.000Z"))).toBe(
      false,
    );
    expect(entryDayMatchesContext(null, context)).toBe(false);
    expect(entryDayMatchesContext("", context)).toBe(false);
  });

  it("parses set times and only fires inside the 15–30 minute reminder window", () => {
    expect(parseSetTimeMinutes("23:00")).toBe(23 * 60);
    expect(parseSetTimeMinutes("09h05")).toBe(9 * 60 + 5);
    expect(parseSetTimeMinutes("23.30")).toBe(23 * 60 + 30);
    expect(parseSetTimeMinutes("24:00")).toBeNull();
    expect(parseSetTimeMinutes("23:75")).toBeNull();
    expect(parseSetTimeMinutes(null)).toBeNull();

    // 22:40 local -> reminders for 22:55, 23:00 and 23:10 fall in range.
    expect(minutesUntilSetTime("22:55", context.minutes)).toBe(15);
    expect(minutesUntilSetTime("23:00", context.minutes)).toBe(20);
    expect(minutesUntilSetTime("23:10", context.minutes)).toBe(30);
    expect(minutesUntilSetTime("22:54", context.minutes)).toBe(14);
    expect(minutesUntilSetTime("23:11", context.minutes)).toBe(31);
    expect(minutesUntilSetTime("22:30", context.minutes)).toBeNull();
    // Midnight rollover: 23:45 local -> 00:05 set is 20 minutes away
    expect(minutesUntilSetTime("00:05", 23 * 60 + 45)).toBe(20);
    expect(minutesUntilSetTime("00:15", 23 * 60 + 45)).toBe(30);
    expect(minutesUntilSetTime("00:30", 23 * 60 + 45)).toBeNull();
    expect(minutesUntilSetTime(null, context.minutes)).toBeNull();
  });
});
