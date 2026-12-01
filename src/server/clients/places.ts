import {
  openMeteoGeocodingItemSchema,
  openMeteoGeocodingResponseSchema,
  type PlaceCandidate,
} from "@/domain/schemas";
import { ExternalApiError } from "@/server/clients/musicbrainz";

const OPEN_METEO_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const OPEN_METEO_GET_PLACE_URL = "https://geocoding-api.open-meteo.com/v1/get";

export type PlacesLanguage = "gl" | "pt" | "es";

const MAX_PLACE_CACHE_ENTRIES = 500;
const POSITIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes for failed/empty lookups

interface PlaceCacheEntry {
  value: string | null;
  expiresAt: number;
}

const placeNameCache = new Map<string, PlaceCacheEntry>();
const inFlightPlaceLookups = new Map<string, Promise<string | null>>();

export function clearPlaceNameCache(): void {
  placeNameCache.clear();
  inFlightPlaceLookups.clear();
}

function setPlaceCacheEntry(key: string, value: string | null, ttlMs: number): void {
  if (placeNameCache.size >= MAX_PLACE_CACHE_ENTRIES && !placeNameCache.has(key)) {
    const oldestKey = placeNameCache.keys().next().value;
    if (oldestKey) {
      placeNameCache.delete(oldestKey);
    }
  }
  placeNameCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export async function getLocalizedPlaceName(
  placeId: string | null | undefined,
  language: PlacesLanguage,
  fallbackName: string | null,
  timeoutMs = 800,
): Promise<string | null> {
  if (!placeId || !/^\d+$/.test(placeId)) {
    return fallbackName;
  }

  const cacheKey = `${placeId}:${language}`;
  const cached = placeNameCache.get(cacheKey);
  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return cached.value ?? fallbackName;
    }
    placeNameCache.delete(cacheKey);
  }

  const existingInFlight = inFlightPlaceLookups.get(cacheKey);
  if (existingInFlight) {
    return (await existingInFlight) ?? fallbackName;
  }

  const lookupPromise = (async (): Promise<string | null> => {
    try {
      const params = new URLSearchParams({
        id: placeId,
        language,
      });
      const response = await fetch(`${OPEN_METEO_GET_PLACE_URL}?${params.toString()}`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: "application/json",
        },
      });
      if (!response.ok) {
        setPlaceCacheEntry(cacheKey, null, NEGATIVE_CACHE_TTL_MS);
        return null;
      }

      const json: unknown = await response.json();
      const parsed = openMeteoGeocodingItemSchema.safeParse(json);
      if (!parsed.success) {
        setPlaceCacheEntry(cacheKey, null, NEGATIVE_CACHE_TTL_MS);
        return null;
      }

      const localizedName = parsed.data.name.trim();
      if (!localizedName) {
        setPlaceCacheEntry(cacheKey, null, NEGATIVE_CACHE_TTL_MS);
        return null;
      }

      setPlaceCacheEntry(cacheKey, localizedName, POSITIVE_CACHE_TTL_MS);
      return localizedName;
    } catch {
      setPlaceCacheEntry(cacheKey, null, NEGATIVE_CACHE_TTL_MS);
      return null;
    } finally {
      inFlightPlaceLookups.delete(cacheKey);
    }
  })();

  inFlightPlaceLookups.set(cacheKey, lookupPromise);
  return (await lookupPromise) ?? fallbackName;
}

export async function searchPlaces(
  query: string,
  limit = 6,
  timeoutMs = 8_000,
  language: PlacesLanguage = "gl",
): Promise<PlaceCandidate[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    name: cleaned,
    count: String(Math.min(Math.max(limit, 1), 10)),
    language,
    format: "json",
  });

  const response = await fetch(`${OPEN_METEO_GEOCODING_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new ExternalApiError(
      "open-meteo-geocoding",
      response.status,
      `Open-Meteo geocoding failed with HTTP ${response.status}`,
    );
  }

  let json: unknown;
  try {
    json = (await response.json()) as unknown;
  } catch {
    throw new ExternalApiError(
      "open-meteo-geocoding",
      502,
      "Malformed Open-Meteo geocoding response",
    );
  }

  const parsed = openMeteoGeocodingResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExternalApiError(
      "open-meteo-geocoding",
      502,
      "Malformed Open-Meteo geocoding payload",
    );
  }

  return parsed.data.results.slice(0, limit).map((item) => ({
    placeId: String(item.id),
    name: item.name,
    province: item.admin2?.trim() || null,
    region: item.admin1?.trim() || null,
    country: item.country?.trim() || null,
    countryCode: item.country_code?.trim().toUpperCase() || null,
    latitude: item.latitude,
    longitude: item.longitude,
  }));
}
