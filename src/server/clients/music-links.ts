import { z } from "zod";
import { normalizeArtistName } from "@/domain/artist-matching";
import {
  buildAppleMusicAlbumUrl,
  buildAppleMusicArtistUrl,
  buildQobuzAlbumUrl,
  buildQobuzArtistUrl,
  buildSpotifyAlbumUrl,
  buildSpotifyArtistUrl,
  isAllowedMusicRedirectUrl,
  type ResolvableMusicPlatform,
  toGeoAppleMusicUrl,
} from "@/domain/external-links";
import { MUSICBRAINZ_USER_AGENT } from "@/server/clients/musicbrainz";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const ODESLI_LINKS_URL = "https://api.song.link/v1-alpha.1/links";
const MUSICBRAINZ_ARTIST_URL = "https://musicbrainz.org/ws/2/artist";
const DEFAULT_TIMEOUT_MS = 3_500;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 2_000;

const itunesArtistSearchSchema = z.object({
  results: z
    .array(
      z.object({
        artistName: z.string().optional(),
        artistLinkUrl: z.string().optional(),
      }),
    )
    .default([]),
});

const itunesAlbumLookupSchema = z.object({
  results: z
    .array(
      z.object({
        artistName: z.string().optional(),
        collectionName: z.string().optional(),
        collectionViewUrl: z.string().optional(),
      }),
    )
    .default([]),
});

const odesliResponseSchema = z.object({
  linksByPlatform: z
    .record(
      z.string(),
      z.object({
        url: z.string().optional(),
      }),
    )
    .optional(),
});

const mbUrlRelationsSchema = z.object({
  relations: z
    .array(
      z.object({
        url: z.object({ resource: z.string() }).optional(),
      }),
    )
    .default([]),
});

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const resolvedCache = new Map<string, CacheEntry>();

export function clearMusicLinkCache(): void {
  resolvedCache.clear();
}

function getCached(key: string): string | null {
  const entry = resolvedCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    resolvedCache.delete(key);
    return null;
  }
  return entry.url;
}

function setCached(key: string, url: string): void {
  if (resolvedCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = resolvedCache.keys().next().value;
    if (oldest !== undefined) {
      resolvedCache.delete(oldest);
    }
  }
  resolvedCache.set(key, { url, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": MUSICBRAINZ_USER_AGENT,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

async function lookupAppleMusicArtistUrl(
  artistName: string,
  timeoutMs: number,
): Promise<string | null> {
  const params = new URLSearchParams({
    term: artistName,
    entity: "musicArtist",
    country: "ES",
    limit: "5",
  });
  const json = await fetchJson(`${ITUNES_SEARCH_URL}?${params.toString()}`, timeoutMs);
  const parsed = itunesArtistSearchSchema.safeParse(json);
  if (!parsed.success || parsed.data.results.length === 0) {
    return null;
  }

  const targetNorm = normalizeArtistName(artistName);
  const match =
    parsed.data.results.find(
      (item) =>
        item.artistName &&
        item.artistLinkUrl &&
        normalizeArtistName(item.artistName) === targetNorm,
    ) ?? parsed.data.results.find((item) => Boolean(item.artistLinkUrl));

  return match?.artistLinkUrl ? toGeoAppleMusicUrl(match.artistLinkUrl) : null;
}

async function lookupAppleMusicAlbumUrl(
  artistName: string,
  albumTitle: string,
  timeoutMs: number,
): Promise<string | null> {
  const params = new URLSearchParams({
    term: `${artistName} ${albumTitle}`.trim(),
    entity: "album",
    country: "ES",
    limit: "8",
  });
  const json = await fetchJson(`${ITUNES_SEARCH_URL}?${params.toString()}`, timeoutMs);
  const parsed = itunesAlbumLookupSchema.safeParse(json);
  if (!parsed.success || parsed.data.results.length === 0) {
    return null;
  }

  const targetArtist = normalizeArtistName(artistName);
  const targetAlbum = normalizeArtistName(albumTitle);

  const exact =
    parsed.data.results.find(
      (item) =>
        item.artistName &&
        item.collectionName &&
        item.collectionViewUrl &&
        normalizeArtistName(item.artistName) === targetArtist &&
        normalizeArtistName(item.collectionName) === targetAlbum,
    ) ??
    parsed.data.results.find(
      (item) =>
        item.artistName &&
        item.collectionName &&
        item.collectionViewUrl &&
        normalizeArtistName(item.artistName) === targetArtist &&
        normalizeArtistName(item.collectionName).includes(targetAlbum),
    ) ??
    parsed.data.results.find(
      (item) =>
        item.collectionName &&
        item.collectionViewUrl &&
        normalizeArtistName(item.collectionName) === targetAlbum,
    );

  return exact?.collectionViewUrl ? toGeoAppleMusicUrl(exact.collectionViewUrl) : null;
}

async function lookupMusicBrainzStreamingUrl(
  mbid: string,
  platform: ResolvableMusicPlatform,
  timeoutMs: number,
): Promise<string | null> {
  const cleanMbid = mbid.trim();
  if (!cleanMbid) return null;

  const params = new URLSearchParams({ inc: "url-rels", fmt: "json" });
  const json = await fetchJson(
    `${MUSICBRAINZ_ARTIST_URL}/${encodeURIComponent(cleanMbid)}?${params.toString()}`,
    timeoutMs,
  );
  const parsed = mbUrlRelationsSchema.safeParse(json);
  if (!parsed.success) return null;

  for (const rel of parsed.data.relations) {
    const resource = rel.url?.resource?.trim();
    if (!resource) continue;

    if (platform === "apple") {
      const geo = toGeoAppleMusicUrl(resource);
      if (geo) return geo;
    } else if (isAllowedMusicRedirectUrl(platform, resource)) {
      return resource;
    }
  }
  return null;
}

async function lookupOdesliPlatformUrl(
  seedUrl: string,
  platform: "spotify" | "qobuz",
  timeoutMs: number,
): Promise<string | null> {
  const params = new URLSearchParams({
    url: seedUrl,
    userCountry: "ES",
  });
  const json = await fetchJson(`${ODESLI_LINKS_URL}?${params.toString()}`, timeoutMs);
  const parsed = odesliResponseSchema.safeParse(json);
  if (!parsed.success) return null;

  const candidate = parsed.data.linksByPlatform?.[platform]?.url?.trim();
  if (!candidate || !isAllowedMusicRedirectUrl(platform, candidate)) {
    return null;
  }
  return candidate;
}

export function buildFallbackMusicUrl(options: {
  platform: ResolvableMusicPlatform;
  kind: "artist" | "album";
  artistName: string;
  albumTitle?: string | null | undefined;
}): string {
  const { platform, kind, artistName, albumTitle } = options;
  if (kind === "album" && albumTitle?.trim()) {
    switch (platform) {
      case "apple":
        return buildAppleMusicAlbumUrl(artistName, albumTitle);
      case "spotify":
        return buildSpotifyAlbumUrl(artistName, albumTitle);
      case "qobuz":
        return buildQobuzAlbumUrl(artistName, albumTitle);
    }
  }
  switch (platform) {
    case "apple":
      return buildAppleMusicArtistUrl(artistName);
    case "spotify":
      return buildSpotifyArtistUrl(artistName);
    case "qobuz":
      return buildQobuzArtistUrl(artistName);
  }
}

export async function resolveExternalMusicLink(options: {
  platform: ResolvableMusicPlatform;
  kind: "artist" | "album";
  artistName: string;
  albumTitle?: string | null | undefined;
  mbid?: string | null | undefined;
  timeoutMs?: number;
}): Promise<string> {
  const artistName = options.artistName.trim();
  const albumTitle = options.albumTitle?.trim() || "";
  const mbid = options.mbid?.trim() || "";
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fallback = buildFallbackMusicUrl({
    platform: options.platform,
    kind: options.kind,
    artistName,
    albumTitle,
  });

  if (!artistName) {
    return fallback;
  }

  const cacheKey = `${options.platform}|${options.kind}|${normalizeArtistName(artistName)}|${normalizeArtistName(albumTitle)}|${mbid}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return cached;
  }

  let resolved: string | null = null;

  if (options.platform === "apple") {
    if (options.kind === "album" && albumTitle) {
      resolved = await lookupAppleMusicAlbumUrl(artistName, albumTitle, timeoutMs);
    } else {
      resolved =
        (mbid ? await lookupMusicBrainzStreamingUrl(mbid, "apple", timeoutMs) : null) ??
        (await lookupAppleMusicArtistUrl(artistName, timeoutMs));
    }
  } else if (options.kind === "artist") {
    if (mbid) {
      resolved = await lookupMusicBrainzStreamingUrl(mbid, options.platform, timeoutMs);
    }
  } else if (options.kind === "album" && albumTitle) {
    const appleSeed = await lookupAppleMusicAlbumUrl(artistName, albumTitle, timeoutMs);
    if (appleSeed) {
      resolved = await lookupOdesliPlatformUrl(appleSeed, options.platform, timeoutMs);
    }
  }

  const finalUrl =
    resolved && isAllowedMusicRedirectUrl(options.platform, resolved) ? resolved : fallback;
  setCached(cacheKey, finalUrl);
  return finalUrl;
}
