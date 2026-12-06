/**
 * Automatic artist-photo search schedule (all times UTC):
 * - Missing photo:
 *   - 1st failed search -> retry during the first hour of the next day.
 *   - 2nd failed search and any later one -> only once per month (first day of next month).
 * - Existing (non-locked) photo:
 *   - Not attempted to be updated again until 1 year later.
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

export function computeNextPhotoRefreshAt(now: Date): Date {
  return new Date(
    Date.UTC(
      now.getUTCFullYear() + 1,
      now.getUTCMonth(),
      now.getUTCDate(),
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds(),
      now.getUTCMilliseconds(),
    ),
  );
}

export function oneYearBeforeUtc(now: Date): Date {
  const targetYear = now.getUTCFullYear() - 1;
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const isLeapDay = month === 1 && day === 29;
  return new Date(
    Date.UTC(
      targetYear,
      month,
      isLeapDay ? 28 : day,
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds(),
      now.getUTCMilliseconds(),
    ),
  );
}

export function isPhotoRefreshDue(
  artist: {
    imagePath: string | null;
    imageLocked: boolean;
    photoNextAttemptAt: Date | null;
    syncedAt?: Date | null;
  },
  now: Date,
): boolean {
  if (artist.imageLocked || artist.imagePath === null) {
    return false;
  }
  if (artist.photoNextAttemptAt !== null) {
    return artist.photoNextAttemptAt.getTime() <= now.getTime();
  }
  if (artist.syncedAt) {
    return computeNextPhotoRefreshAt(artist.syncedAt).getTime() <= now.getTime();
  }
  return false;
}
