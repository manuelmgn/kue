import type { PlaceCandidate } from "@/domain/schemas";

export interface LocationSnapshot {
  id: string;
  location: string | null;
  locationPlaceId?: string | null | undefined;
  locationProvince?: string | null | undefined;
  locationRegion?: string | null | undefined;
  locationCountry?: string | null | undefined;
  locationCountryCode?: string | null | undefined;
  locationLatitude?: number | null | undefined;
  locationLongitude?: number | null | undefined;
}

/**
 * Reconstructs a `PlaceCandidate` for `<PlaceAutocomplete>` from a saved festival or edition row.
 */
export function buildPlaceCandidateFromLocation(
  record: LocationSnapshot,
  fallbackIdPrefix: string,
): PlaceCandidate | null {
  if (!record.location) {
    return null;
  }
  return {
    placeId: record.locationPlaceId ?? `${fallbackIdPrefix}-${record.id}`,
    name: record.location,
    province: record.locationProvince ?? null,
    region: record.locationRegion ?? null,
    country: record.locationCountry ?? null,
    countryCode: record.locationCountryCode ?? null,
    latitude: record.locationLatitude ?? 0,
    longitude: record.locationLongitude ?? 0,
  };
}
