/**
 * Automatic artist-photo search schedule (all times UTC):
 * - 1st failed search  -> retry during the first hour of the next day.
 * - 2nd failed search and any later one -> only once per month (first day of next month).
 */
export function startOfNextUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export function startOfNextUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export function computeNextPhotoAttemptAt(failures: number, now: Date): Date {
  return failures <= 1 ? startOfNextUtcDay(now) : startOfNextUtcMonth(now);
}
