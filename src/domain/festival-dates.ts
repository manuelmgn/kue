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

export function computeDaysUntil(startDate: string | null, todayIso: string): number | null {
  if (!startDate) return null;
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return null;
  const diff = Math.round((startMs - todayMs) / 86_400_000);
  return diff >= 0 ? diff : null;
}
