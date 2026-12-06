import { normalizeArtistName } from "@/domain/artist-matching";
import {
  audioDbArtistResponseSchema,
  itunesAlbumSearchResponseSchema,
  wikidataEntitiesResponseSchema,
} from "@/domain/schemas";
import { searchDeezerAlbumCover, searchDeezerArtistPhoto } from "@/server/clients/deezer";
import { fetchMusicBrainzArtistRelations } from "@/server/clients/musicbrainz";
import { fetchWikipediaArtistInfo } from "@/server/clients/wikipedia";

const CLIENT_USER_AGENT = "KUE/1.0 (https://kue.app; festival-prep)";
const THEAUDIODB_BASE_URL = "https://www.theaudiodb.com/api/v1/json/123";
const WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php";
const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const COVER_ART_ARCHIVE_BASE_URL = "https://coverartarchive.org/release-group";

const RASTER_FILENAME_RE = /\.(?:jpe?g|png|webp)$/i;

function isHttpUrl(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://");
}

function toWikimediaFilePathUrl(filename: string): string | null {
  const cleaned = filename.trim().replace(/^File:/i, "");
  if (!cleaned || !RASTER_FILENAME_RE.test(cleaned)) {
    return null;
  }
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(cleaned)}?width=600`;
}

function upscaleItunesArtworkUrl(url: string | undefined): string | null {
  if (!isHttpUrl(url)) {
    return null;
  }
  return url.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, "/600x600bb.$1");
}

function pushUniqueUrl(list: string[], url: string | null | undefined): void {
  if (!isHttpUrl(url)) {
    return;
  }
  const normalized = url.trim();
  if (!list.includes(normalized)) {
    list.push(normalized);
  }
}

async function fetchJsonBestEffort(url: string, timeoutMs: number): Promise<unknown> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": CLIENT_USER_AGENT,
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

function extractAudioDbUrls(item: {
  strArtistThumb?: string | null | undefined;
  strArtistWideThumb?: string | null | undefined;
  strArtistFanart?: string | null | undefined;
}): string[] {
  const urls: string[] = [];
  pushUniqueUrl(urls, item.strArtistThumb);
  pushUniqueUrl(urls, item.strArtistWideThumb);
  pushUniqueUrl(urls, item.strArtistFanart);
  return urls;
}

export async function searchTheAudioDbArtistPhoto(options: {
  artistName: string;
  mbid?: string | null | undefined;
  mbidOnly?: boolean;
  timeoutMs?: number;
}): Promise<string[]> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const mbid = options.mbid?.trim();

  if (mbid) {
    const byMbidJson = await fetchJsonBestEffort(
      `${THEAUDIODB_BASE_URL}/artist-mb.php?${new URLSearchParams({ i: mbid }).toString()}`,
      timeoutMs,
    );
    const parsedMbid = audioDbArtistResponseSchema.safeParse(byMbidJson);
    const first = parsedMbid.success ? parsedMbid.data.artists?.[0] : undefined;
    if (first) {
      const urls = extractAudioDbUrls(first);
      if (urls.length > 0) {
        return urls;
      }
    }
  }

  if (options.mbidOnly) {
    return [];
  }

  const trimmedName = options.artistName.trim();
  if (!trimmedName) {
    return [];
  }

  const byNameJson = await fetchJsonBestEffort(
    `${THEAUDIODB_BASE_URL}/search.php?${new URLSearchParams({ s: trimmedName }).toString()}`,
    timeoutMs,
  );
  const parsedName = audioDbArtistResponseSchema.safeParse(byNameJson);
  if (!parsedName.success || !parsedName.data.artists?.length) {
    return [];
  }

  const targetNorm = normalizeArtistName(trimmedName);
  const exact = parsedName.data.artists.find(
    (item) => item.strArtist && normalizeArtistName(item.strArtist) === targetNorm,
  );
  return exact ? extractAudioDbUrls(exact) : [];
}

export interface WikidataArtistMedia {
  imageUrl: string | null;
  sitelinks: { en?: string; es?: string };
}

export async function fetchWikidataArtistMedia(
  wikidataId: string,
  timeoutMs = 8_000,
): Promise<WikidataArtistMedia> {
  const cleaned = wikidataId.trim();
  if (!/^Q\d+$/i.test(cleaned)) {
    return { imageUrl: null, sitelinks: {} };
  }

  const params = new URLSearchParams({
    action: "wbgetentities",
    ids: cleaned,
    props: "claims|sitelinks",
    format: "json",
  });
  const json = await fetchJsonBestEffort(`${WIKIDATA_API_URL}?${params.toString()}`, timeoutMs);
  const parsed = wikidataEntitiesResponseSchema.safeParse(json);
  if (!parsed.success) {
    return { imageUrl: null, sitelinks: {} };
  }

  const entity = parsed.data.entities[cleaned] ?? Object.values(parsed.data.entities)[0];
  if (!entity) {
    return { imageUrl: null, sitelinks: {} };
  }

  let imageUrl: string | null = null;
  for (const claim of entity.claims?.P18 ?? []) {
    const rawValue = claim.mainsnak?.datavalue?.value;
    if (typeof rawValue === "string") {
      const candidate = toWikimediaFilePathUrl(rawValue);
      if (candidate) {
        imageUrl = candidate;
        break;
      }
    }
  }

  const sitelinks: { en?: string; es?: string } = {};
  const enTitle = entity.sitelinks?.enwiki?.title;
  const esTitle = entity.sitelinks?.eswiki?.title;
  if (enTitle) {
    sitelinks.en = enTitle;
  }
  if (esTitle) {
    sitelinks.es = esTitle;
  }

  return { imageUrl, sitelinks };
}

export async function searchItunesArtistArtwork(
  artistName: string,
  timeoutMs = 8_000,
): Promise<string | null> {
  const trimmed = artistName.trim();
  if (!trimmed) {
    return null;
  }

  const params = new URLSearchParams({
    term: trimmed,
    entity: "album",
    limit: "5",
  });
  const json = await fetchJsonBestEffort(`${ITUNES_SEARCH_URL}?${params.toString()}`, timeoutMs);
  const parsed = itunesAlbumSearchResponseSchema.safeParse(json);
  if (!parsed.success) {
    return null;
  }

  const targetNorm = normalizeArtistName(trimmed);
  const exact = parsed.data.results.find(
    (item) => item.artistName && normalizeArtistName(item.artistName) === targetNorm,
  );
  if (!exact) {
    return null;
  }

  return upscaleItunesArtworkUrl(exact.artworkUrl100 ?? exact.artworkUrl60);
}

export async function searchItunesAlbumCover(
  artistName: string,
  albumTitle: string,
  timeoutMs = 8_000,
): Promise<string | null> {
  const cleanArtist = artistName.trim();
  const cleanAlbum = albumTitle.trim();
  if (!cleanArtist || !cleanAlbum) {
    return null;
  }

  const params = new URLSearchParams({
    term: `${cleanArtist} ${cleanAlbum}`,
    entity: "album",
    limit: "5",
  });
  const json = await fetchJsonBestEffort(`${ITUNES_SEARCH_URL}?${params.toString()}`, timeoutMs);
  const parsed = itunesAlbumSearchResponseSchema.safeParse(json);
  if (!parsed.success) {
    return null;
  }

  const targetArtist = normalizeArtistName(cleanArtist);
  const targetAlbum = normalizeArtistName(cleanAlbum);

  const exact =
    parsed.data.results.find(
      (item) =>
        item.artistName &&
        item.collectionName &&
        normalizeArtistName(item.artistName) === targetArtist &&
        normalizeArtistName(item.collectionName) === targetAlbum,
    ) ??
    parsed.data.results.find(
      (item) =>
        item.artistName &&
        item.collectionName &&
        normalizeArtistName(item.artistName) === targetArtist &&
        normalizeArtistName(item.collectionName).includes(targetAlbum),
    );

  if (!exact) {
    return null;
  }

  return upscaleItunesArtworkUrl(exact.artworkUrl100 ?? exact.artworkUrl60);
}

export interface ResolveArtistMediaOptions {
  artistName: string;
  mbid?: string | null | undefined;
  existingBio?: string | null | undefined;
  /**
   * When true (e.g. after manual disambiguation), prioritize MBID-grounded sources
   * (TheAudioDB by MBID, MusicBrainz url-rels -> Commons/Wikidata P18 & sitelinks)
   * before falling back to name-only searches that can match the wrong homonym.
   */
  preferMbidMedia?: boolean;
  timeoutMs?: number;
}

export interface ResolvedArtistMedia {
  deezerId: string | null;
  bio: string | null;
  photoCandidates: string[];
}

/**
 * Multi-source artist media resolver designed to remain reliable on cloud/serverless platforms
 * (e.g. Vercel) where Deezer's public API is frequently rate-limited or IP-blocked:
 * 1. Deezer + TheAudioDB (MBID & name) + Wikipedia (EN/ES) in parallel.
 * 2. MusicBrainz `url-rels` -> Wikimedia Commons / Wikidata P18 + sitelinks (when needed).
 * 3. iTunes Search API exact-artist album artwork as final fallback.
 */
export async function resolveArtistMedia(
  options: ResolveArtistMediaOptions,
): Promise<ResolvedArtistMedia> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const photoCandidates: string[] = [];

  if (options.preferMbidMedia && options.mbid) {
    const [mbidAudioDbUrls, relations] = await Promise.all([
      searchTheAudioDbArtistPhoto({
        artistName: options.artistName,
        mbid: options.mbid,
        mbidOnly: true,
        timeoutMs,
      }),
      fetchMusicBrainzArtistRelations(options.mbid, timeoutMs),
    ]);

    for (const url of mbidAudioDbUrls) {
      pushUniqueUrl(photoCandidates, url);
    }
    if (relations.commonsImageFile) {
      pushUniqueUrl(photoCandidates, toWikimediaFilePathUrl(relations.commonsImageFile));
    }

    let bio = options.existingBio ?? null;
    if (relations.wikidataId) {
      const wikidata = await fetchWikidataArtistMedia(relations.wikidataId, timeoutMs);
      pushUniqueUrl(photoCandidates, wikidata.imageUrl);

      if (wikidata.sitelinks.en || wikidata.sitelinks.es) {
        const sitelinkWiki = await fetchWikipediaArtistInfo(options.artistName, {
          timeoutMs,
          preferredTitles: wikidata.sitelinks,
          includeSpanishFallback: Boolean(wikidata.sitelinks.es),
        });
        pushUniqueUrl(photoCandidates, sitelinkWiki.imageUrl);
        bio = bio ?? sitelinkWiki.bio;
      }
    }

    let deezerId: string | null = null;
    if (photoCandidates.length === 0) {
      const [deezerPhoto, nameAudioDbUrls, wikiInfo] = await Promise.all([
        searchDeezerArtistPhoto(options.artistName, timeoutMs),
        searchTheAudioDbArtistPhoto({
          artistName: options.artistName,
          timeoutMs,
        }),
        !bio
          ? fetchWikipediaArtistInfo(options.artistName, {
              timeoutMs,
              includeSpanishFallback: true,
            })
          : Promise.resolve({ bio: null, imageUrl: null }),
      ]);
      deezerId = deezerPhoto?.deezerId ?? null;
      pushUniqueUrl(photoCandidates, deezerPhoto?.imageUrl);
      for (const url of nameAudioDbUrls) {
        pushUniqueUrl(photoCandidates, url);
      }
      pushUniqueUrl(photoCandidates, wikiInfo.imageUrl);
      bio = bio ?? wikiInfo.bio;

      if (photoCandidates.length === 0) {
        const itunesArt = await searchItunesArtistArtwork(options.artistName, timeoutMs);
        pushUniqueUrl(photoCandidates, itunesArt);
      }
    } else if (!bio) {
      const wikiInfo = await fetchWikipediaArtistInfo(options.artistName, {
        timeoutMs,
        includeSpanishFallback: true,
      });
      bio = wikiInfo.bio;
    }

    return {
      deezerId,
      bio: bio ?? null,
      photoCandidates,
    };
  }

  const [deezerPhoto, audioDbUrls, wikiInfo] = await Promise.all([
    searchDeezerArtistPhoto(options.artistName, timeoutMs),
    searchTheAudioDbArtistPhoto({
      artistName: options.artistName,
      mbid: options.mbid,
      timeoutMs,
    }),
    fetchWikipediaArtistInfo(options.artistName, {
      timeoutMs,
      includeSpanishFallback: true,
    }),
  ]);

  pushUniqueUrl(photoCandidates, deezerPhoto?.imageUrl);
  const deezerOnlyCount = photoCandidates.length;
  for (const url of audioDbUrls) {
    pushUniqueUrl(photoCandidates, url);
  }
  pushUniqueUrl(photoCandidates, wikiInfo.imageUrl);

  let bio = options.existingBio ?? wikiInfo.bio;
  let hasNonDeezerPhoto = photoCandidates.length > deezerOnlyCount;

  if (options.mbid && (!hasNonDeezerPhoto || !bio)) {
    const relations = await fetchMusicBrainzArtistRelations(options.mbid, timeoutMs);
    if (relations.commonsImageFile) {
      const before = photoCandidates.length;
      pushUniqueUrl(photoCandidates, toWikimediaFilePathUrl(relations.commonsImageFile));
      if (photoCandidates.length > before) {
        hasNonDeezerPhoto = true;
      }
    }

    if (relations.wikidataId) {
      const wikidata = await fetchWikidataArtistMedia(relations.wikidataId, timeoutMs);
      const beforeWikidata = photoCandidates.length;
      pushUniqueUrl(photoCandidates, wikidata.imageUrl);
      if (photoCandidates.length > beforeWikidata) {
        hasNonDeezerPhoto = true;
      }

      if ((!hasNonDeezerPhoto || !bio) && (wikidata.sitelinks.en || wikidata.sitelinks.es)) {
        const sitelinkWiki = await fetchWikipediaArtistInfo(options.artistName, {
          timeoutMs,
          preferredTitles: wikidata.sitelinks,
          includeSpanishFallback: true,
        });
        const beforeSitelink = photoCandidates.length;
        pushUniqueUrl(photoCandidates, sitelinkWiki.imageUrl);
        if (photoCandidates.length > beforeSitelink) {
          hasNonDeezerPhoto = true;
        }
        bio = bio ?? sitelinkWiki.bio;
      }
    }
  }

  if (!hasNonDeezerPhoto) {
    const itunesArt = await searchItunesArtistArtwork(options.artistName, timeoutMs);
    pushUniqueUrl(photoCandidates, itunesArt);
  }

  return {
    deezerId: deezerPhoto?.deezerId ?? null,
    bio: bio ?? null,
    photoCandidates,
  };
}

export async function resolveAlbumCoverCandidates(options: {
  artistName: string;
  albumTitle: string;
  releaseGroupMbid?: string | null | undefined;
  timeoutMs?: number;
}): Promise<string[]> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const candidates: string[] = [];

  const deezerCover = await searchDeezerAlbumCover(
    options.artistName,
    options.albumTitle,
    timeoutMs,
  );
  pushUniqueUrl(candidates, deezerCover);

  if (!deezerCover) {
    const itunesCover = await searchItunesAlbumCover(
      options.artistName,
      options.albumTitle,
      timeoutMs,
    );
    pushUniqueUrl(candidates, itunesCover);
  }

  // Cover Art Archive last: many release-groups have no artwork (404), so it is only tried
  // (sequentially) when the faster sources produced nothing usable.
  if (options.releaseGroupMbid?.trim()) {
    pushUniqueUrl(
      candidates,
      `${COVER_ART_ARCHIVE_BASE_URL}/${encodeURIComponent(options.releaseGroupMbid.trim())}/front-500`,
    );
  }

  return candidates;
}
