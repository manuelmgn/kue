import { describe, expect, it } from "vitest";
import {
  buildAmazonMusicAlbumUrl,
  buildAmazonMusicArtistUrl,
  buildAppleMusicAlbumUrl,
  buildAppleMusicArtistUrl,
  buildMusicLinkResolverUrl,
  buildQobuzAlbumUrl,
  buildQobuzArtistUrl,
  buildSpotifyAlbumUrl,
  buildSpotifyArtistUrl,
  buildYouTubeAlbumUrl,
  buildYouTubeArtistUrl,
  buildYouTubeLiveUrl,
  getAlbumExternalLinks,
  getArtistExternalLinks,
  isAllowedMusicRedirectUrl,
  toAmazonMusicUrl,
  toGeoAppleMusicUrl,
  toOpenQobuzUrl,
} from "@/domain/external-links";

describe("domain/external-links", () => {
  it("builds fallback URLs for Apple Music, Spotify, Qobuz, YouTube, and YouTube Live", () => {
    expect(buildAppleMusicArtistUrl("Tim Hecker")).toBe(
      "https://music.apple.com/search?term=Tim%20Hecker",
    );
    expect(buildSpotifyArtistUrl("Tim Hecker")).toBe(
      "https://open.spotify.com/search/Tim%20Hecker/artists",
    );
    expect(buildQobuzArtistUrl("Tim Hecker")).toBe(
      "https://www.qobuz.com/es-es/search/artists/Tim%20Hecker",
    );
    expect(buildAmazonMusicArtistUrl("Tim Hecker")).toBe(
      "https://music.amazon.es/search/Tim%20Hecker",
    );
    expect(buildAmazonMusicAlbumUrl("Tim Hecker", "Virgins")).toBe(
      "https://music.amazon.es/search/Tim%20Hecker%20Virgins",
    );
    expect(buildYouTubeArtistUrl("Tim Hecker")).toBe(
      "https://www.youtube.com/results?search_query=Tim%20Hecker",
    );
    expect(buildYouTubeLiveUrl("Tim Hecker")).toBe(
      "https://www.youtube.com/results?search_query=Tim%20Hecker%20live",
    );
  });

  it("properly URL-encodes special characters (&, /, |, quotes, accents)", () => {
    expect(buildAppleMusicArtistUrl("Mabe Fratti & Bill Orcutt")).toBe(
      "https://music.apple.com/search?term=Mabe%20Fratti%20%26%20Bill%20Orcutt",
    );
    expect(buildSpotifyAlbumUrl("Tim Hecker", "Virgins")).toBe(
      "https://open.spotify.com/search/Tim%20Hecker%20Virgins/albums",
    );
    expect(buildQobuzAlbumUrl("Tim Hecker", "Virgins")).toBe(
      "https://www.qobuz.com/es-es/search/albums/Tim%20Hecker%20Virgins",
    );
    expect(buildYouTubeArtistUrl("BIG|BRAVE")).toBe(
      "https://www.youtube.com/results?search_query=BIG%7CBRAVE",
    );
    expect(buildYouTubeLiveUrl("Diamanda Galás / Live")).toBe(
      "https://www.youtube.com/results?search_query=Diamanda%20Gal%C3%A1s%20%2F%20Live%20live",
    );
    expect(buildAppleMusicAlbumUrl("William Basinski", "'Passing the Cup'")).toBe(
      "https://music.apple.com/search?term=William%20Basinski%20'Passing%20the%20Cup'",
    );
    expect(buildYouTubeAlbumUrl("Sarah Davachi", "Cantus, Descant")).toBe(
      "https://www.youtube.com/results?search_query=Sarah%20Davachi%20Cantus%2C%20Descant",
    );
  });

  it("normalizes Apple Music and Qobuz deep links and validates redirect hosts", () => {
    expect(toGeoAppleMusicUrl("https://music.apple.com/us/artist/tim-hecker/16058742?uo=4")).toBe(
      "https://geo.music.apple.com/us/artist/tim-hecker/16058742",
    );
    expect(toGeoAppleMusicUrl("https://evil.example/artist/1")).toBeNull();

    expect(toOpenQobuzUrl("/es-es/interpreter/tim-hecker/919093")).toBe(
      "https://open.qobuz.com/artist/919093",
    );
    expect(
      toOpenQobuzUrl("https://www.qobuz.com/es-es/album/virgins-tim-hecker/0888002933348"),
    ).toBe("https://open.qobuz.com/album/0888002933348");
    expect(toOpenQobuzUrl("https://evil.example/album/123")).toBeNull();

    expect(
      isAllowedMusicRedirectUrl("apple", "https://geo.music.apple.com/us/album/virgins/700918466"),
    ).toBe(true);
    expect(isAllowedMusicRedirectUrl("spotify", "https://open.spotify.com/album/abc123")).toBe(
      true,
    );
    expect(isAllowedMusicRedirectUrl("qobuz", "https://open.qobuz.com/album/xyz")).toBe(true);
    expect(toAmazonMusicUrl("http://music.amazon.es/artists/B001234567/tim-hecker")).toBe(
      "https://music.amazon.es/artists/B001234567/tim-hecker",
    );
    expect(toAmazonMusicUrl("https://evil.example/artists/B001234567")).toBeNull();
    expect(isAllowedMusicRedirectUrl("amazon", "https://music.amazon.es/artists/B001234567")).toBe(
      true,
    );
    expect(isAllowedMusicRedirectUrl("amazon", "https://evil.example/artists/B001234567")).toBe(
      false,
    );
    expect(isAllowedMusicRedirectUrl("apple", "https://evil.example/phish")).toBe(false);
    expect(isAllowedMusicRedirectUrl("spotify", "http://open.spotify.com/album/abc")).toBe(false);
  });

  it("returns resolver URLs for Apple Music, Spotify, and Qobuz plus direct YouTube links", () => {
    const artistLinks = getArtistExternalLinks("  Barker  ", { mbid: "mbid-1" });
    expect(artistLinks.appleMusic).toBe(
      buildMusicLinkResolverUrl({
        platform: "apple",
        kind: "artist",
        artistName: "Barker",
        mbid: "mbid-1",
      }),
    );
    expect(artistLinks.spotify).toContain(
      "/api/music-link?platform=spotify&kind=artist&artist=Barker&mbid=mbid-1",
    );
    expect(artistLinks.qobuz).toContain(
      "/api/music-link?platform=qobuz&kind=artist&artist=Barker&mbid=mbid-1",
    );
    expect(artistLinks.amazonMusic).toContain(
      "/api/music-link?platform=amazon&kind=artist&artist=Barker&mbid=mbid-1",
    );
    expect(artistLinks.youtube).toContain("search_query=Barker");
    expect(artistLinks.youtubeLive).toContain("search_query=Barker%20live");

    const albumLinks = getAlbumExternalLinks("Tim Hecker", "Virgins", { albumMbid: "rg-123" });
    expect(albumLinks.appleMusic).toContain(
      "/api/music-link?platform=apple&kind=album&artist=Tim+Hecker&album=Virgins&albumMbid=rg-123",
    );
    expect(albumLinks.spotify).toContain(
      "/api/music-link?platform=spotify&kind=album&artist=Tim+Hecker&album=Virgins&albumMbid=rg-123",
    );
    expect(albumLinks.qobuz).toContain(
      "/api/music-link?platform=qobuz&kind=album&artist=Tim+Hecker&album=Virgins&albumMbid=rg-123",
    );
    expect(albumLinks.amazonMusic).toContain(
      "/api/music-link?platform=amazon&kind=album&artist=Tim+Hecker&album=Virgins&albumMbid=rg-123",
    );
    expect(albumLinks.youtube).toBe(
      "https://www.youtube.com/results?search_query=Tim%20Hecker%20Virgins",
    );
  });
});
