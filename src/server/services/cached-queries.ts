import { cache } from "react";
import {
  type EditionSummaryWithFestivalAndCount,
  type EditionWithFestivalAndCount,
  getEditionByBrandAndYear,
  getEditionForEditByBrandAndYear,
  listHomeEntries,
  listUserEditionsWithCounts,
} from "@/server/services/festivals";
import {
  getShellBadgeCounts,
  getUnreadNotificationCount,
  type ShellBadgeCounts,
} from "@/server/services/notifications";

export const getCachedUserEditionsWithCounts = cache(
  (userId: string): Promise<EditionSummaryWithFestivalAndCount[]> =>
    listUserEditionsWithCounts(userId),
);

export const getCachedEditionByBrandAndYear = cache(
  (brandSlug: string, year: number): Promise<EditionSummaryWithFestivalAndCount | null> =>
    getEditionByBrandAndYear(brandSlug, year),
);

export const getCachedEditionForEditByBrandAndYear = cache(
  (brandSlug: string, year: number): Promise<EditionWithFestivalAndCount | null> =>
    getEditionForEditByBrandAndYear(brandSlug, year),
);

export const getCachedHomeEntries = cache((userId: string) => listHomeEntries(userId));

export const getCachedUnreadNotificationCount = cache(
  (userId: string): Promise<number> => getUnreadNotificationCount(userId),
);

export const getCachedShellBadgeCounts = cache(
  (userId: string, isAdmin = false): Promise<ShellBadgeCounts> =>
    getShellBadgeCounts(userId, undefined, { isAdmin }),
);
