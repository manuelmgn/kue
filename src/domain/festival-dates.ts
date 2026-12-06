export function isPastDate(
  startDate: string | null,
  endDate: string | null,
  year: number,
  today: string,
): boolean {
  if (endDate) return endDate < today;
  if (startDate) return startDate < today;
  return year < Number(today.slice(0, 4));
}

function toIsoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

/**
 * Returns true starting the day after a festival edition ends (`endDate < today`,
 * or `startDate < today` if no end date, or `year < currentYear` if undated).
 */
export function isEditionPast(
  edition: {
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    year: number;
  },
  todayIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  return isPastDate(
    toIsoDate(edition.startDate),
    toIsoDate(edition.endDate),
    edition.year,
    todayIso,
  );
}

export function computeDaysUntil(startDate: string | null, todayIso: string): number | null {
  if (!startDate) return null;
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return null;
  const diff = Math.round((startMs - todayMs) / 86_400_000);
  return diff >= 0 ? diff : null;
}
