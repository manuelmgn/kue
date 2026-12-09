import { z } from "zod";
import { normalizeArtistName } from "@/domain/artist-matching";
import {
  buildAmazonMusicAlbumUrl,
  buildAmazonMusicArtistUrl,
  buildAppleMusicAlbumUrl,
  buildAppleMusicArtistUrl,
  buildQobuzAlbumUrl,
  buildQobuzArtistUrl,
  buildSpotifyAlbumUrl,
  buildSpotifyArtistUrl,
  isAllowedMusicRedirectUrl,
  type ResolvableMusicPlatform,
  toAmazonMusicUrl,
  toGeoAppleMusicUrl,
  toOpenQobuzUrl,
} from "@/domain/external-links";
import { MUSICBRAINZ_USER_AGENT, scheduleMusicBrainzRequest } from "@/server/clients/musicbrainz";
import { cleanEnvString } from "@/server/env";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const MUSICBRAINZ_BASE_URL = "https://musicbrainz.org/ws/2";
const WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_SEARCH_URL = "https://api.spotify.com/v1/search";
const QOBUZ_AUTOSUGGEST_URL = "https://www.qobuz.com/v4/es-es/catalog/search/autosuggest";
const QOBUZ_BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const DEFAULT_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 2_000;

const qobuzArtistItemSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: z.string(),
  url: z.string().optional(),
});

const qobuzAlbumItemSchema = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string(),
  artist: z.string().optional(),
  url: z.string().optional(),
});

const qobuzAutosuggestSchema = z.object({
  artists: z.union([z.record(z.string(), qobuzArtistItemSchema), z.array(z.unknown())]).optional(),
  albums: z.union([z.record(z.string(), qobuzAlbumItemSchema), z.array(z.unknown())]).optional(),
});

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

const mbUrlRelationsSchema = z.object({
  relations: z
    .array(
      z.object({
        type: z.string().optional(),
        url: z.object({ resource: z.string() }).optional(),
      }),
    )
    .default([]),
});

const mbReleaseListSchema = z.object({
  releases: z
    .array(
      z.object({
        relations: z
          .array(
            z.object({
              url: z.object({ resource: z.string() }).optional(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

const wikidataSearchSchema = z.object({
  search: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().optional(),
      }),
    )
    .default([]),
});

const wikidataEntitiesSchema = z.object({
  entities: z
    .record(
      z.string(),
      z.object({
        labels: z.record(z.string(), z.object({ value: z.string() })).optional(),
        claims: z
          .record(
            z.string(),
            z.array(
              z.object({
                mainsnak: z
                  .object({
                    datavalue: z
                      .object({
                        value: z.unknown(),
                      })
                      .optional(),
                  })
                  .optional(),
              }),
            ),
          )
          .optional(),
      }),
    )
    .default({}),
});

const spotifyTokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
});

const spotifySearchSchema = z.object({
  artists: z
    .object({
      items: z
        .array(
          z.object({
            name: z.string(),
            external_urls: z.object({ spotify: z.string().optional() }).optional(),
          }),
        )
        .default([]),
    })
    .optional(),
  albums: z
    .object({
      items: z
        .array(
          z.object({
            name: z.string(),
            artists: z.array(z.object({ name: z.string() })).default([]),
            external_urls: z.object({ spotify: z.string().optional() }).optional(),
          }),
        )
        .default([]),
    })
    .optional(),
});

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const resolvedCache = new Map<string, CacheEntry>();
let cachedSpotifyToken: { token: string; expiresAt: number } | null = null;

export function clearMusicLinkCache(): void {
  resolvedCache.clear();
  cachedSpotifyToken = null;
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

function readWikidataStringClaim(
  claims:
    | Record<
        string,
        Array<{ mainsnak?: { datavalue?: { value?: unknown } | undefined } | undefined }>
      >
    | undefined,
  prop: string,
): string | null {
  const val = claims?.[prop]?.[0]?.mainsnak?.datavalue?.value;
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

async function fetchJson(
  url: string,
  timeoutMs: number,
  headers: Record<string, string> = {},
): Promise<unknown> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": MUSICBRAINZ_USER_AGENT,
        Accept: "application/json",
        ...headers,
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

async function fetchQobuzAutosuggest(
  query: string,
  timeoutMs: number,
): Promise<{
  artists: Array<z.infer<typeof qobuzArtistItemSchema>>;
  albums: Array<z.infer<typeof qobuzAlbumItemSchema>>;
}> {
  const params = new URLSearchParams({ q: query });
  const json = await fetchJson(`${QOBUZ_AUTOSUGGEST_URL}?${params.toString()}`, timeoutMs, {
    "User-Agent": QOBUZ_BROWSER_UA,
    "X-Requested-With": "XMLHttpRequest",
  });
  const parsed = qobuzAutosuggestSchema.safeParse(json);
  if (!parsed.success) {
    return { artists: [], albums: [] };
  }

  const artists =
    parsed.data.artists && !Array.isArray(parsed.data.artists)
      ? Object.values(parsed.data.artists)
      : [];
  const albums =
    parsed.data.albums && !Array.isArray(parsed.data.albums)
      ? Object.values(parsed.data.albums)
      : [];

  return { artists, albums };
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

function normalizePlatformUrl(platform: ResolvableMusicPlatform, resource: string): string | null {
  if (platform === "apple") {
    return toGeoAppleMusicUrl(resource);
  }
  if (platform === "qobuz") {
    return (
      toOpenQobuzUrl(resource) ?? (isAllowedMusicRedirectUrl("qobuz", resource) ? resource : null)
    );
  }
  if (platform === "amazon") {
    return toAmazonMusicUrl(resource);
  }
  return isAllowedMusicRedirectUrl(platform, resource) ? resource : null;
}

async function lookupMusicBrainzArtistStreamingUrl(
  mbid: string,
  platform: ResolvableMusicPlatform,
  timeoutMs: number,
): Promise<{ url: string | null; wikidataId: string | null }> {
  const cleanMbid = mbid.trim();
  if (!cleanMbid) return { url: null, wikidataId: null };

  const params = new URLSearchParams({ inc: "url-rels", fmt: "json" });
  const json = await scheduleMusicBrainzRequest(() =>
    fetchJson(
      `${MUSICBRAINZ_BASE_URL}/artist/${encodeURIComponent(cleanMbid)}?${params.toString()}`,
      timeoutMs,
    ),
  );
  const parsed = mbUrlRelationsSchema.safeParse(json);
  if (!parsed.success) return { url: null, wikidataId: null };

  let wikidataId: string | null = null;
  for (const rel of parsed.data.relations) {
    const resource = rel.url?.resource?.trim();
    if (!resource) continue;

    if (!wikidataId) {
      const wdMatch = resource.match(/wikidata\.org\/(?:wiki|entity)\/(Q\d+)/i);
      if (wdMatch?.[1]) {
        wikidataId = wdMatch[1];
      }
    }

    const normalized = normalizePlatformUrl(platform, resource);
    if (normalized) {
      return { url: normalized, wikidataId };
    }
  }
  return { url: null, wikidataId };
}

async function lookupMusicBrainzReleaseGroupStreamingUrl(
  albumMbid: string,
  platform: ResolvableMusicPlatform,
  timeoutMs: number,
): Promise<string | null> {
  const cleanMbid = albumMbid.trim();
  if (!cleanMbid) return null;

  const params = new URLSearchParams({
    "release-group": cleanMbid,
    inc: "url-rels",
    limit: "10",
    fmt: "json",
  });
  const json = await scheduleMusicBrainzRequest(() =>
    fetchJson(`${MUSICBRAINZ_BASE_URL}/release?${params.toString()}`, timeoutMs),
  );
  const parsed = mbReleaseListSchema.safeParse(json);
  if (!parsed.success) return null;

  for (const release of parsed.data.releases) {
    for (const rel of release.relations) {
      const resource = rel.url?.resource?.trim();
      if (!resource) continue;
      const normalized = normalizePlatformUrl(platform, resource);
      if (normalized) {
        return normalized;
      }
    }
  }
  return null;
}

async function lookupWikidataArtistPropertyByQid(
  qid: string,
  prop: "P1902" | "P6276",
  timeoutMs: number,
): Promise<string | null> {
  const params = new URLSearchParams({
    action: "wbgetentities",
    ids: qid,
    props: "claims",
    format: "json",
  });
  const json = await fetchJson(`${WIKIDATA_API_URL}?${params.toString()}`, timeoutMs);
  const parsed = wikidataEntitiesSchema.safeParse(json);
  if (!parsed.success) return null;

  const entity = parsed.data.entities[qid] ?? Object.values(parsed.data.entities)[0];
  const id = readWikidataStringClaim(entity?.claims, prop);
  if (!id || !/^[A-Za-z0-9]{8,40}$/.test(id)) {
    return null;
  }
  return prop === "P1902"
    ? `https://open.spotify.com/artist/${id}`
    : `https://music.amazon.es/artists/${id}`;
}

async function lookupWikidataArtistPropertyByName(
  artistName: string,
  mbid: string | null,
  prop: "P1902" | "P6276",
  timeoutMs: number,
): Promise<string | null> {
  const searchParams = new URLSearchParams({
    action: "wbsearchentities",
    search: artistName,
    language: "en",
    limit: "5",
    format: "json",
  });
  const searchJson = await fetchJson(`${WIKIDATA_API_URL}?${searchParams.toString()}`, timeoutMs);
  const searchParsed = wikidataSearchSchema.safeParse(searchJson);
  if (!searchParsed.success || searchParsed.data.search.length === 0) {
    return null;
  }

  const ids = searchParsed.data.search.map((item) => item.id).join("|");
  const entParams = new URLSearchParams({
    action: "wbgetentities",
    ids,
    props: "claims|labels",
    format: "json",
  });
  const entJson = await fetchJson(`${WIKIDATA_API_URL}?${entParams.toString()}`, timeoutMs);
  const entParsed = wikidataEntitiesSchema.safeParse(entJson);
  if (!entParsed.success) return null;

  const targetNorm = normalizeArtistName(artistName);
  let nameMatchId: string | null = null;
  const formatUrl = (id: string) =>
    prop === "P1902"
      ? `https://open.spotify.com/artist/${id}`
      : `https://music.amazon.es/artists/${id}`;

  for (const entity of Object.values(entParsed.data.entities)) {
    const propId = readWikidataStringClaim(entity.claims, prop);
    if (!propId || !/^[A-Za-z0-9]{8,40}$/.test(propId)) {
      continue;
    }

    const entityMbid = readWikidataStringClaim(entity.claims, "P434");
    if (mbid && entityMbid && entityMbid.toLowerCase() === mbid.toLowerCase()) {
      return formatUrl(propId);
    }

    const labelEn = entity.labels?.en?.value ?? "";
    const labelEs = entity.labels?.es?.value ?? "";
    if (
      !nameMatchId &&
      (normalizeArtistName(labelEn) === targetNorm || normalizeArtistName(labelEs) === targetNorm)
    ) {
      nameMatchId = propId;
    }
  }

  return nameMatchId ? formatUrl(nameMatchId) : null;
}

async function getSpotifyAppAccessToken(timeoutMs: number): Promise<string | null> {
  const clientId = cleanEnvString(process.env.SPOTIFY_CLIENT_ID);
  const clientSecret = cleanEnvString(process.env.SPOTIFY_CLIENT_SECRET);
  if (!clientId || !clientSecret) {
    return null;
  }

  if (cachedSpotifyToken && cachedSpotifyToken.expiresAt > Date.now() + 30_000) {
    return cachedSpotifyToken.token;
  }

  try {
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    if (!response.ok) {
      return null;
    }
    const parsed = spotifyTokenSchema.safeParse(await response.json());
    if (!parsed.success) {
      return null;
    }
    cachedSpotifyToken = {
      token: parsed.data.access_token,
      expiresAt: Date.now() + parsed.data.expires_in * 1000,
    };
    return parsed.data.access_token;
  } catch {
    return null;
  }
}

async function lookupSpotifyViaWebApi(
  kind: "artist" | "album",
  artistName: string,
  albumTitle: string,
  timeoutMs: number,
): Promise<string | null> {
  const token = await getSpotifyAppAccessToken(timeoutMs);
  if (!token) {
    return null;
  }

  const query =
    kind === "album" && albumTitle
      ? `album:${albumTitle} artist:${artistName}`
      : `artist:${artistName}`;
  const params = new URLSearchParams({
    q: query,
    type: kind,
    market: "ES",
    limit: "5",
  });
  const json = await fetchJson(`${SPOTIFY_SEARCH_URL}?${params.toString()}`, timeoutMs, {
    Authorization: `Bearer ${token}`,
  });
  const parsed = spotifySearchSchema.safeParse(json);
  if (!parsed.success) {
    return null;
  }

  const targetArtist = normalizeArtistName(artistName);
  if (kind === "artist") {
    const items = parsed.data.artists?.items ?? [];
    const match =
      items.find(
        (item) => normalizeArtistName(item.name) === targetArtist && item.external_urls?.spotify,
      ) ?? items.find((item) => Boolean(item.external_urls?.spotify));
    return match?.external_urls?.spotify ?? null;
  }

  const targetAlbum = normalizeArtistName(albumTitle);
  const items = parsed.data.albums?.items ?? [];
  const match =
    items.find(
      (item) =>
        item.external_urls?.spotify &&
        normalizeArtistName(item.name) === targetAlbum &&
        item.artists.some((a) => normalizeArtistName(a.name) === targetArtist),
    ) ??
    items.find(
      (item) =>
        item.external_urls?.spotify &&
        normalizeArtistName(item.name).includes(targetAlbum) &&
        item.artists.some((a) => normalizeArtistName(a.name) === targetArtist),
    ) ??
    items.find((item) => Boolean(item.external_urls?.spotify));

  return match?.external_urls?.spotify ?? null;
}

function qobuzArtistMatches(candidateName: string, targetNorm: string): boolean {
  const candNorm = normalizeArtistName(candidateName);
  if (!candNorm || !targetNorm) return false;
  if (candNorm === targetNorm) return true;
  // Compare punctuation-stripped forms (e.g. "BIG|BRAVE" vs "Big Brave")
  const stripPunct = (s: string) => s.replace(/[^a-z0-9]+/g, "");
  return stripPunct(candNorm) === stripPunct(targetNorm);
}

async function lookupQobuzArtistUrl(artistName: string, timeoutMs: number): Promise<string | null> {
  const { artists } = await fetchQobuzAutosuggest(artistName, timeoutMs);
  if (artists.length === 0) return null;

  const targetNorm = normalizeArtistName(artistName);
  const exact =
    artists.find((a) => normalizeArtistName(a.name) === targetNorm) ??
    artists.find((a) => qobuzArtistMatches(a.name, targetNorm));

  if (!exact) return null;
  const id = String(exact.id).trim();
  return /^\d+$/.test(id) ? `https://open.qobuz.com/artist/${id}` : null;
}

async function lookupQobuzAlbumUrl(
  artistName: string,
  albumTitle: string,
  timeoutMs: number,
): Promise<string | null> {
  const { albums } = await fetchQobuzAutosuggest(`${artistName} ${albumTitle}`.trim(), timeoutMs);
  if (albums.length === 0) return null;

  const targetArtist = normalizeArtistName(artistName);
  const targetAlbum = normalizeArtistName(albumTitle);

  const byMatchingArtist = albums.filter(
    (album) => album.artist && qobuzArtistMatches(album.artist, targetArtist),
  );
  if (byMatchingArtist.length === 0) {
    return null;
  }

  const best =
    byMatchingArtist.find((album) => normalizeArtistName(album.title) === targetAlbum) ??
    byMatchingArtist.find((album) => normalizeArtistName(album.title).includes(targetAlbum)) ??
    byMatchingArtist.find((album) => targetAlbum.includes(normalizeArtistName(album.title)));

  if (!best) return null;
  const id = String(best.id).trim();
  return /^[a-z0-9]+$/i.test(id) ? `https://open.qobuz.com/album/${id}` : null;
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
      case "amazon":
        return buildAmazonMusicAlbumUrl(artistName, albumTitle);
    }
  }
  switch (platform) {
    case "apple":
      return buildAppleMusicArtistUrl(artistName);
    case "spotify":
      return buildSpotifyArtistUrl(artistName);
    case "qobuz":
      return buildQobuzArtistUrl(artistName);
    case "amazon":
      return buildAmazonMusicArtistUrl(artistName);
  }
}

export async function resolveExternalMusicLink(options: {
  platform: ResolvableMusicPlatform;
  kind: "artist" | "album";
  artistName: string;
  albumTitle?: string | null | undefined;
  mbid?: string | null | undefined;
  albumMbid?: string | null | undefined;
  timeoutMs?: number;
}): Promise<string> {
  const artistName = options.artistName.trim();
  const albumTitle = options.albumTitle?.trim() || "";
  const mbid = options.mbid?.trim() || "";
  const albumMbid = options.albumMbid?.trim() || "";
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

  const cacheKey = `${options.platform}|${options.kind}|${normalizeArtistName(artistName)}|${normalizeArtistName(albumTitle)}|${mbid}|${albumMbid}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return cached;
  }

  let resolved: string | null = null;

  if (options.platform === "apple") {
    if (options.kind === "album" && albumTitle) {
      resolved =
        (await lookupAppleMusicAlbumUrl(artistName, albumTitle, timeoutMs)) ??
        (albumMbid
          ? await lookupMusicBrainzReleaseGroupStreamingUrl(albumMbid, "apple", timeoutMs)
          : null);
    } else {
      const mbResult = mbid
        ? await lookupMusicBrainzArtistStreamingUrl(mbid, "apple", timeoutMs)
        : { url: null, wikidataId: null };
      resolved = mbResult.url ?? (await lookupAppleMusicArtistUrl(artistName, timeoutMs));
    }
  } else if (options.platform === "qobuz") {
    if (options.kind === "album" && albumTitle) {
      resolved =
        (await lookupQobuzAlbumUrl(artistName, albumTitle, timeoutMs)) ??
        (albumMbid
          ? await lookupMusicBrainzReleaseGroupStreamingUrl(albumMbid, "qobuz", timeoutMs)
          : null);
    } else {
      const mbResult = mbid
        ? await lookupMusicBrainzArtistStreamingUrl(mbid, "qobuz", timeoutMs)
        : { url: null, wikidataId: null };
      resolved = mbResult.url ?? (await lookupQobuzArtistUrl(artistName, timeoutMs));
    }
  } else if (options.platform === "amazon") {
    if (options.kind === "album" && albumTitle) {
      resolved = albumMbid
        ? await lookupMusicBrainzReleaseGroupStreamingUrl(albumMbid, "amazon", timeoutMs)
        : null;
    } else {
      const mbResult = mbid
        ? await lookupMusicBrainzArtistStreamingUrl(mbid, "amazon", timeoutMs)
        : { url: null, wikidataId: null };
      resolved =
        mbResult.url ??
        (mbResult.wikidataId
          ? await lookupWikidataArtistPropertyByQid(mbResult.wikidataId, "P6276", timeoutMs)
          : null) ??
        (await lookupWikidataArtistPropertyByName(artistName, mbid || null, "P6276", timeoutMs));
    }
  } else if (options.platform === "spotify") {
    if (options.kind === "album" && albumTitle) {
      resolved =
        (await lookupSpotifyViaWebApi("album", artistName, albumTitle, timeoutMs)) ??
        (albumMbid
          ? await lookupMusicBrainzReleaseGroupStreamingUrl(albumMbid, "spotify", timeoutMs)
          : null);
    } else {
      resolved = await lookupSpotifyViaWebApi("artist", artistName, "", timeoutMs);
      if (!resolved) {
        const mbResult = mbid
          ? await lookupMusicBrainzArtistStreamingUrl(mbid, "spotify", timeoutMs)
          : { url: null, wikidataId: null };
        resolved =
          mbResult.url ??
          (mbResult.wikidataId
            ? await lookupWikidataArtistPropertyByQid(mbResult.wikidataId, "P1902", timeoutMs)
            : null) ??
          (await lookupWikidataArtistPropertyByName(artistName, mbid || null, "P1902", timeoutMs));
      }
    }
  }

  const finalUrl =
    resolved && isAllowedMusicRedirectUrl(options.platform, resolved) ? resolved : fallback;
  setCached(cacheKey, finalUrl);
  return finalUrl;
}
