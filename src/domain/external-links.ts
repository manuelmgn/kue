export type ResolvableMusicPlatform = "apple" | "spotify" | "qobuz";

export interface ArtistExternalLinks {
  appleMusic: string;
  spotify: string;
  qobuz: string;
  youtube: string;
  youtubeLive: string;
}

export interface AlbumExternalLinks {
  appleMusic: string;
  spotify: string;
  qobuz: string;
  youtube: string;
}

const ALLOWED_REDIRECT_HOSTS: Record<ResolvableMusicPlatform, ReadonlyArray<string>> = {
  apple: ["geo.music.apple.com", "music.apple.com", "itunes.apple.com"],
  spotify: ["open.spotify.com"],
  qobuz: ["open.qobuz.com", "play.qobuz.com", "www.qobuz.com"],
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
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

export function buildSpotifyAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

export function buildQobuzArtistUrl(artistName: string): string {
  const query = artistName.trim();
  return `https://www.qobuz.com/es-es/search?q=${encodeURIComponent(query)}`;
}

export function buildQobuzAlbumUrl(artistName: string, albumTitle: string): string {
  const query = `${artistName.trim()} ${albumTitle.trim()}`.trim();
  return `https://www.qobuz.com/es-es/search?q=${encodeURIComponent(query)}`;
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
    youtube: buildYouTubeArtistUrl(artistName),
    youtubeLive: buildYouTubeLiveUrl(artistName),
  };
}

export function getAlbumExternalLinks(artistName: string, albumTitle: string): AlbumExternalLinks {
  return {
    appleMusic: buildMusicLinkResolverUrl({
      platform: "apple",
      kind: "album",
      artistName,
      albumTitle,
    }),
    spotify: buildMusicLinkResolverUrl({
      platform: "spotify",
      kind: "album",
      artistName,
      albumTitle,
    }),
    qobuz: buildMusicLinkResolverUrl({
      platform: "qobuz",
      kind: "album",
      artistName,
      albumTitle,
    }),
    youtube: buildYouTubeAlbumUrl(artistName, albumTitle),
  };
}
