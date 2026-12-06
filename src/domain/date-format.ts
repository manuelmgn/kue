function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseCalendarDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseTimestamp(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatUtcDayMonth(date: Date): string {
  return `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}`;
}

function formatUtcDate(date: Date): string {
  return `${formatUtcDayMonth(date)}/${date.getUTCFullYear()}`;
}

function formatLocalDayMonth(date: Date): string {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
}

function formatLocalDate(date: Date): string {
  return `${formatLocalDayMonth(date)}/${date.getFullYear()}`;
}

function formatLocalTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Formats a calendar date range (festival start/end) in DMY numeric format:
 * - Same year range: `dd/mm – dd/mm/aaaa`
 * - Cross-year range: `dd/mm/aaaa – dd/mm/aaaa`
 * - Single date: `dd/mm/aaaa`
 * - Undated: `aaaa`
 */
export function formatDateRange(
  startDate: Date | string | null | undefined,
  endDate: Date | string | null | undefined,
  year: number,
): string {
  const start = parseCalendarDate(startDate);
  const end = parseCalendarDate(endDate);
  if (!start && !end) {
    return String(year);
  }
  if (start && end && formatUtcDate(start) !== formatUtcDate(end)) {
    if (start.getUTCFullYear() === end.getUTCFullYear()) {
      return `${formatUtcDayMonth(start)} – ${formatUtcDate(end)}`;
    }
    return `${formatUtcDate(start)} – ${formatUtcDate(end)}`;
  }
  const single = start ?? end;
  return single ? formatUtcDate(single) : String(year);
}

/**
 * Formats a compact calendar date range (without year) in DMY numeric format:
 * - Range: `dd/mm – dd/mm`
 * - Single date: `dd/mm`
 * - Undated: `aaaa`
 */
export function formatCompactDateRange(
  startDate: Date | string | null | undefined,
  endDate: Date | string | null | undefined,
  year: number,
): string {
  const start = parseCalendarDate(startDate);
  const end = parseCalendarDate(endDate);
  if (!start && !end) {
    return String(year);
  }
  if (start && end && formatUtcDate(start) !== formatUtcDate(end)) {
    return `${formatUtcDayMonth(start)} – ${formatUtcDayMonth(end)}`;
  }
  const single = start ?? end;
  return single ? formatUtcDayMonth(single) : String(year);
}

/**
 * Formats a timestamp as `dd/mm` (day before month).
 */
export function formatShortDate(value: Date | string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) {
    return "";
  }
  return formatLocalDayMonth(date);
}

/**
 * Formats a timestamp as `dd/mm, HH:mm` (day before month).
 */
export function formatShortDateTime(value: Date | string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) {
    return "";
  }
  return `${formatLocalDayMonth(date)}, ${formatLocalTime(date)}`;
}

/**
 * Formats a timestamp as `dd/mm/aaaa, HH:mm` (day before month).
 */
export function formatDateTime(value: Date | string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) {
    return "";
  }
  return `${formatLocalDate(date)}, ${formatLocalTime(date)}`;
}
