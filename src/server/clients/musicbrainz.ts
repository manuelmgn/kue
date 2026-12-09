import {
  type MusicBrainzArtistCandidate,
  musicBrainzArtistDetailResponseSchema,
  musicBrainzArtistSearchResponseSchema,
  musicBrainzReleaseGroupResponseSchema,
  type ReleaseType,
} from "@/domain/schemas";
import { createRateLimiter, type RateLimiter } from "@/server/rate-limiter";

const MUSICBRAINZ_BASE_URL = "https://musicbrainz.org/ws/2";
export const MUSICBRAINZ_USER_AGENT = "KUE/1.0 (https://github.com/manuelmgn/kue)";
const MUSICBRAINZ_MAX_ATTEMPTS = 3;
const MUSICBRAINZ_RETRY_BASE_MS = 2_000;
const MUSICBRAINZ_RETRY_MAX_MS = 8_000;
let musicBrainzRetryBaseMs = MUSICBRAINZ_RETRY_BASE_MS;
export const MUSICBRAINZ_MIN_INTERVAL_MS = 1100;

/** Max release groups requested from the browse endpoint (MusicBrainz allows up to 100). */
const RELEASE_GROUP_BROWSE_LIMIT = 100;
/** Max release groups kept on the artist shelf after filtering and sorting. */
const SHELF_MAX_RELEASES = 15;
/** Extra slots for collaborative release groups so they are never crowded out. */
const SHELF_MAX_COLLAB_RELEASES = 10;
const NOISY_SECONDARY_TYPES = new Set([
  "compilation",
  "remix",
  "dj-mix",
  "mixtape/street",
  "interview",
  "spokenword",
  "audiobook",
  "demo",
]);

export class ExternalApiError extends Error {
  readonly status: number;
  readonly service: string;

  constructor(service: string, status: number, message: string) {
    super(message);
    this.name = "ExternalApiError";
    this.service = service;
    this.status = status;
  }
}

export interface MusicBrainzArtistRelations {
  wikidataId: string | null;
  commonsImageFile: string | null;
}

function extractWikidataId(url: string): string | null {
  const match = url.match(/wikidata\.org\/(?:wiki|entity)\/(Q\d+)/i);
  return match?.[1] ?? null;
}

function extractWikimediaCommonsFile(url: string): string | null {
  const match = url.match(/commons\.wikimedia\.org\/wiki\/File:(.+?)(?:[?#]|$)/i);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Best-effort lookup of an artist's URL relations (`wikidata`, Wikimedia Commons `image`).
 * Never throws so enrichment failures never fail an artist sync.
 */
export async function fetchMusicBrainzArtistRelations(
  mbid: string,
  timeoutMs = 10_000,
): Promise<MusicBrainzArtistRelations> {
  const cleaned = mbid.trim();
  if (!cleaned) {
    return { wikidataId: null, commonsImageFile: null };
  }

  try {
    const params = new URLSearchParams({ inc: "url-rels", fmt: "json" });
    const json = await getMusicBrainzJson(
      `artist/${encodeURIComponent(cleaned)}`,
      params,
      timeoutMs,
      "artist relations",
    );
    const parsed = musicBrainzArtistDetailResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { wikidataId: null, commonsImageFile: null };
    }

    let wikidataId: string | null = null;
    let commonsImageFile: string | null = null;

    for (const rel of parsed.data.relations) {
      const resource = rel.url?.resource;
      if (!resource) {
        continue;
      }
      if (!wikidataId && rel.type === "wikidata") {
        wikidataId = extractWikidataId(resource);
      } else if (!commonsImageFile && rel.type === "image") {
        commonsImageFile = extractWikimediaCommonsFile(resource);
      }
    }

    return { wikidataId, commonsImageFile };
  } catch {
    return { wikidataId: null, commonsImageFile: null };
  }
}

export interface NormalizedReleaseGroup {
  mbid: string;
  title: string;
  releaseYear: number | null;
  releaseType: ReleaseType;
  artistCredit: string | null;
  creditedArtistMbids: string[];
}

// Process-wide limiter (survives HMR) so that *every* MusicBrainz call — background sync and
// interactive disambiguation alike — respects the ≥1.1 s etiquette required by MusicBrainz.
const globalForMusicBrainz = globalThis as typeof globalThis & {
  kueMusicBrainzLimiter?: RateLimiter;
};

function getLimiter(): RateLimiter {
  globalForMusicBrainz.kueMusicBrainzLimiter ??= createRateLimiter(MUSICBRAINZ_MIN_INTERVAL_MS);
  return globalForMusicBrainz.kueMusicBrainzLimiter;
}

/** Overrides the MusicBrainz min interval (tests use 0 to avoid real waits). */
export function setMusicBrainzMinInterval(ms: number): void {
  getLimiter().setMinInterval(ms);
  musicBrainzRetryBaseMs = ms <= 0 ? 0 : MUSICBRAINZ_RETRY_BASE_MS;
}

function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  const retryAfterSeconds = Number(retryAfterHeader);
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds * 1000, MUSICBRAINZ_RETRY_MAX_MS);
  }
  return Math.min(musicBrainzRetryBaseMs * attempt, MUSICBRAINZ_RETRY_MAX_MS);
}

export function scheduleMusicBrainzRequest<T>(task: () => Promise<T>): Promise<T> {
  return getLimiter().schedule(task);
}

async function getMusicBrainzJson(
  resource: string,
  params: URLSearchParams,
  timeoutMs: number,
  label: string,
): Promise<unknown> {
  return scheduleMusicBrainzRequest(async () => {
    // MusicBrainz answers 503/429 when a shared cloud IP exceeds its rate limit: retry a few
    // times with backoff (honouring Retry-After) before surfacing the error.
    let response: Response | null = null;
    for (let attempt = 1; attempt <= MUSICBRAINZ_MAX_ATTEMPTS; attempt += 1) {
      response = await fetch(`${MUSICBRAINZ_BASE_URL}/${resource}?${params.toString()}`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": MUSICBRAINZ_USER_AGENT,
          Accept: "application/json",
        },
      });
      const retryable = response.status === 503 || response.status === 429;
      if (!retryable || attempt === MUSICBRAINZ_MAX_ATTEMPTS) {
        break;
      }
      const wait = retryDelayMs(attempt, response.headers.get("retry-after"));
      void response.body?.cancel().catch(() => undefined);
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }

    if (!response) {
      throw new ExternalApiError("musicbrainz", 502, `MusicBrainz ${label} returned no response`);
    }

    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new ExternalApiError(
        "musicbrainz",
        response.status,
        `MusicBrainz ${label} failed with HTTP ${response.status}`,
      );
    }

    try {
      return (await response.json()) as unknown;
    } catch {
      throw new ExternalApiError("musicbrainz", 502, `Malformed MusicBrainz ${label} response`);
    }
  });
}

function escapeLucenePhrase(value: string): string {
  return value.replace(/["\\]/g, " ").trim();
}

function parseReleaseYear(rawDate: string | undefined): number | null {
  const match = rawDate?.match(/^(\d{4})/);
  if (!match?.[1]) {
    return null;
  }
  const year = Number(match[1]);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

function buildArtistCredit(
  credits:
    | ReadonlyArray<{
        name?: string | undefined;
        joinphrase?: string | undefined;
        artist?: { id: string; name?: string | undefined } | undefined;
      }>
    | undefined,
): string | null {
  if (!credits || credits.length === 0) {
    return null;
  }
  const text = credits
    .map((credit) => {
      const name = credit.name ?? credit.artist?.name ?? "";
      return `${name}${credit.joinphrase ?? ""}`;
    })
    .join("")
    .trim();
  return text.length > 0 ? text : null;
}

function mapReleaseType(
  primaryType: string | null | undefined,
  secondaryTypes: ReadonlyArray<string>,
): { releaseType: ReleaseType; isNoisy: boolean } {
  const lowerPrimary = (primaryType ?? "").toLowerCase();
  const lowerSecondary = secondaryTypes.map((s) => s.toLowerCase());

  if (lowerSecondary.includes("live")) {
    return { releaseType: "LIVE", isNoisy: false };
  }

  const isNoisy = lowerSecondary.some((s) => NOISY_SECONDARY_TYPES.has(s));

  if (lowerPrimary === "ep") {
    return { releaseType: "EP", isNoisy };
  }
  if (lowerPrimary === "album") {
    return { releaseType: "ALBUM", isNoisy };
  }
  return { releaseType: "OTHER", isNoisy };
}

export async function searchMusicBrainzArtists(
  query: string,
  limit = 5,
  timeoutMs = 10_000,
): Promise<MusicBrainzArtistCandidate[]> {
  const cleaned = escapeLucenePhrase(query);
  if (!cleaned) {
    return [];
  }

  const params = new URLSearchParams({
    query: `artist:"${cleaned}"`,
    fmt: "json",
    limit: String(limit),
  });

  const json = await getMusicBrainzJson("artist", params, timeoutMs, "artist search");
  const parsed = musicBrainzArtistSearchResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExternalApiError("musicbrainz", 502, "Malformed MusicBrainz artist response");
  }

  return parsed.data.artists.slice(0, limit);
}

export async function fetchMusicBrainzReleaseGroups(
  mbid: string,
  limit = RELEASE_GROUP_BROWSE_LIMIT,
  timeoutMs = 10_000,
): Promise<NormalizedReleaseGroup[]> {
  const params = new URLSearchParams({
    artist: mbid,
    type: "album|ep",
    inc: "artist-credits",
    fmt: "json",
    limit: String(Math.min(Math.max(limit, 1), RELEASE_GROUP_BROWSE_LIMIT)),
  });

  const json = await getMusicBrainzJson("release-group", params, timeoutMs, "release-groups");
  const parsed = musicBrainzReleaseGroupResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExternalApiError("musicbrainz", 502, "Malformed MusicBrainz release-group response");
  }

  const annotated = parsed.data["release-groups"].map((rg) => {
    const credits = rg["artist-credit"];
    const creditedArtistMbids = Array.from(
      new Set(
        (credits ?? [])
          .map((credit) => credit.artist?.id)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    return {
      mbid: rg.id,
      title: rg.title,
      releaseYear: parseReleaseYear(rg["first-release-date"]),
      artistCredit: buildArtistCredit(credits),
      creditedArtistMbids,
      ...mapReleaseType(rg["primary-type"], rg["secondary-types"] ?? []),
    };
  });

  // Prefer clean studio/live releases, but fall back to everything for sparse discographies.
  const clean = annotated.filter((item) => !item.isNoisy);
  const chosen = clean.length >= 3 ? clean : annotated;
  const sorted = chosen.sort((a, b) => (b.releaseYear ?? -1) - (a.releaseYear ?? -1));

  // Keep individual and collaborative releases in separate quotas so an artist with a
  // long solo discography never loses their joint albums.
  const individual = sorted
    .filter((item) => item.creditedArtistMbids.length <= 1)
    .slice(0, SHELF_MAX_RELEASES);
  const collaborative = sorted
    .filter((item) => item.creditedArtistMbids.length > 1)
    .slice(0, SHELF_MAX_COLLAB_RELEASES);

  return [...individual, ...collaborative]
    .sort((a, b) => (b.releaseYear ?? -1) - (a.releaseYear ?? -1))
    .map(({ mbid: id, title, releaseYear, releaseType, artistCredit, creditedArtistMbids }) => ({
      mbid: id,
      title,
      releaseYear,
      releaseType,
      artistCredit,
      creditedArtistMbids,
    }));
}
