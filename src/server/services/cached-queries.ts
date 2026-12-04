import { cache } from "react";
import {
  type EditionSummaryWithFestivalAndCount,
  type EditionWithFestivalAndCount,
  getEditionByBrandAndYear,
  getEditionForEditByBrandAndYear,
  listHomeArtists,
  listUserEditionsWithCounts,
} from "@/server/services/festivals";
import { getShellBadgeCounts, getUnreadNotificationCount } from "@/server/services/notifications";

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

export const getCachedHomeArtists = cache((userId: string) => listHomeArtists(userId));

export const getCachedUnreadNotificationCount = cache(
  (userId: string): Promise<number> => getUnreadNotificationCount(userId),
);

export const getCachedShellBadgeCounts = cache(
  (userId: string): Promise<{ unreadNotifications: number; incomingRequests: number }> =>
    getShellBadgeCounts(userId),
);
