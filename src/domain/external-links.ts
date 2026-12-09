export type ResolvableMusicPlatform = "apple" | "spotify" | "qobuz" | "amazon";

export interface ArtistExternalLinks {
  appleMusic: string;
  spotify: string;
  qobuz: string;
  amazonMusic: string;
  youtube: string;
  youtubeLive: string;
}

export interface AlbumExternalLinks {
  appleMusic: string;
  spotify: string;
  qobuz: string;
  amazonMusic: string;
  youtube: string;
}

const ALLOWED_REDIRECT_HOSTS: Record<ResolvableMusicPlatform, ReadonlyArray<string>> = {
  apple: ["geo.music.apple.com", "music.apple.com", "itunes.apple.com"],
  spotify: ["open.spotify.com"],
  qobuz: ["open.qobuz.com", "play.qobuz.com", "www.qobuz.com"],
  amazon: [
    "music.amazon.com",
    "music.amazon.es",
    "music.amazon.co.uk",
    "music.amazon.de",
    "music.amazon.fr",
    "music.amazon.it",
    "music.amazon.ca",
    "music.amazon.co.jp",
    "music.amazon.com.mx",
    "music.amazon.com.br",
  ],
};

/**
 * Normalizes an Apple Music / iTunes URL into Apple's storefront-agnostic
 * `geo.music.apple.com` universal link so it opens reliably in the user's
 * regional Apple Music app or web player.
 */
export function toGeoAppleMusicUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host !== "music.apple.com" &&
      host !== "geo.music.apple.com" &&
      host !== "itunes.apple.com"
    ) {
      return null;
    }
    parsed.protocol = "https:";
    parsed.hostname = "geo.music.apple.com";
    parsed.searchParams.delete("uo");
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Normalizes a Qobuz store/player URL (e.g. `/es-es/interpreter/tim-hecker/919093`
 * or `/es-es/album/virgins-tim-hecker/0888002933348`) into Qobuz's universal
 * `https://open.qobuz.com/artist/{id}` or `https://open.qobuz.com/album/{id}` deep link.
 */
export function toOpenQobuzUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim(), "https://www.qobuz.com");
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "open.qobuz.com" && host !== "play.qobuz.com" && host !== "www.qobuz.com") {
      return null;
    }

    const artistMatch = parsed.pathname.match(
      /(?:^\/(?:[a-z]{2}-[a-z]{2}\/)?(?:interpreter|artist)\/(?:[^/]+\/)?(\d+))\/?$/i,
    );
    if (artistMatch?.[1]) {
      return `https://open.qobuz.com/artist/${artistMatch[1]}`;
    }

    const albumMatch = parsed.pathname.match(
      /(?:^\/(?:[a-z]{2}-[a-z]{2}\/)?album\/(?:[^/]+\/)?([a-z0-9]+))\/?$/i,
    );
    if (albumMatch?.[1]) {
      return `https://open.qobuz.com/album/${albumMatch[1]}`;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes an Amazon Music URL (`music.amazon.*`) to HTTPS while preserving its path.
 */
export function toAmazonMusicUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_REDIRECT_HOSTS.amazon.includes(host)) {
      return null;
    }
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isAllowedMusicRedirectUrl(
  platform: ResolvableMusicPlatform,
  rawUrl: string,
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      return false;
    }
    return ALLOWED_REDIRECT_HOSTS[platform].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function buildAppleMusicArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://music.apple.com/search?term=${encodeURIComponent(query)}`;
}

export function buildAppleMusicAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://music.apple.com/search?term=${encodeURIComponent(query)}`;
}

export function buildSpotifyArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}/artists`;
}

export function buildSpotifyAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}/albums`;
}

export function buildQobuzArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://www.qobuz.com/es-es/search/artists/${encodeURIComponent(query)}`;
}

export function buildQobuzAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://www.qobuz.com/es-es/search/albums/${encodeURIComponent(query)}`;
}

export function buildAmazonMusicArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://music.amazon.es/search/${encodeURIComponent(query)}`;
}

export function buildAmazonMusicAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://music.amazon.es/search/${encodeURIComponent(query)}`;
}

export function buildYouTubeArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

export function buildYouTubeLiveUrl(artistName: string): string {
  const query = `${artistName.trim()} live`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

export function buildYouTubeAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

export function buildMusicLinkResolverUrl(options: {
  platform: ResolvableMusicPlatform;
  kind: "artist" | "album";
  artistName: string;
  albumTitle?: string | null | undefined;
  mbid?: string | null | undefined;
  albumMbid?: string | null | undefined;
}): string {
  const params = new URLSearchParams({
    platform: options.platform,
    kind: options.kind,
    artist: options.artistName.trim(),
  });
  if (options.kind === "album" && options.albumTitle?.trim()) {
    params.set("album", options.albumTitle.trim());
  }
  if (options.mbid?.trim()) {
    params.set("mbid", options.mbid.trim());
  }
  if (options.kind === "album" && options.albumMbid?.trim()) {
    params.set("albumMbid", options.albumMbid.trim());
  }
  return `/api/music-link?${params.toString()}`;
}

export function getArtistExternalLinks(
  artistName: string,
  options: { mbid?: string | null | undefined } = {},
): ArtistExternalLinks {
  return {
    appleMusic: buildMusicLinkResolverUrl({
      platform: "apple",
      kind: "artist",
      artistName,
      mbid: options.mbid,
    }),
    spotify: buildMusicLinkResolverUrl({
      platform: "spotify",
      kind: "artist",
      artistName,
      mbid: options.mbid,
    }),
    qobuz: buildMusicLinkResolverUrl({
      platform: "qobuz",
      kind: "artist",
      artistName,
      mbid: options.mbid,
    }),
    amazonMusic: buildMusicLinkResolverUrl({
      platform: "amazon",
      kind: "artist",
      artistName,
      mbid: options.mbid,
    }),
    youtube: buildYouTubeArtistUrl(artistName),
    youtubeLive: buildYouTubeLiveUrl(artistName),
  };
}

export function getAlbumExternalLinks(
  artistName: string,
  albumTitle: string,
  options: { albumMbid?: string | null | undefined } = {},
): AlbumExternalLinks {
  return {
    appleMusic: buildMusicLinkResolverUrl({
      platform: "apple",
      kind: "album",
      artistName,
      albumTitle,
      albumMbid: options.albumMbid,
    }),
    spotify: buildMusicLinkResolverUrl({
      platform: "spotify",
      kind: "album",
      artistName,
      albumTitle,
      albumMbid: options.albumMbid,
    }),
    qobuz: buildMusicLinkResolverUrl({
      platform: "qobuz",
      kind: "album",
      artistName,
      albumTitle,
      albumMbid: options.albumMbid,
    }),
    amazonMusic: buildMusicLinkResolverUrl({
      platform: "amazon",
      kind: "album",
      artistName,
      albumTitle,
      albumMbid: options.albumMbid,
    }),
    youtube: buildYouTubeAlbumUrl(artistName, albumTitle),
  };
}
