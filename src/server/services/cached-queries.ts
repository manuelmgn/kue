import { cache } from "react";
import {
  type EditionWithFestivalAndCount,
  getEditionByBrandAndYear,
  listHomeArtists,
  listUserEditionsWithCounts,
} from "@/server/services/festivals";

export const getCachedUserEditionsWithCounts = cache(
  (userId: string): Promise<EditionWithFestivalAndCount[]> => listUserEditionsWithCounts(userId),
);

export const getCachedEditionByBrandAndYear = cache(
  (brandSlug: string, year: number): Promise<EditionWithFestivalAndCount | null> =>
    getEditionByBrandAndYear(brandSlug, year),
);

export const getCachedHomeArtists = cache((userId: string) => listHomeArtists(userId));
