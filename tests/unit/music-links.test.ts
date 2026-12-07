import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { clearMusicLinkCache, resolveExternalMusicLink } from "@/server/clients/music-links";

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  clearMusicLinkCache();
});
afterAll(() => server.close());

describe("server/clients/music-links", () => {
  it("resolves direct geo.music.apple.com artist and album links via iTunes Search API", async () => {
    server.use(
      http.get("https://itunes.apple.com/search", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("entity") === "musicArtist") {
          return HttpResponse.json({
            results: [
              {
                artistName: "Tim Hecker",
                artistLinkUrl: "https://music.apple.com/es/artist/tim-hecker/16058742?uo=4",
              },
            ],
          });
        }
        return HttpResponse.json({
          results: [
            {
              artistName: "Tim Hecker",
              collectionName: "Virgins",
              collectionViewUrl: "https://music.apple.com/es/album/virgins/700918466?uo=4",
            },
          ],
        });
      }),
    );

    const artistUrl = await resolveExternalMusicLink({
      platform: "apple",
      kind: "artist",
      artistName: "Tim Hecker",
    });
    expect(artistUrl).toBe("https://geo.music.apple.com/es/artist/tim-hecker/16058742");

    const albumUrl = await resolveExternalMusicLink({
      platform: "apple",
      kind: "album",
      artistName: "Tim Hecker",
      albumTitle: "Virgins",
    });
    expect(albumUrl).toBe("https://geo.music.apple.com/es/album/virgins/700918466");
  });

  it("resolves direct Spotify and Qobuz album URLs via iTunes seed + Odesli", async () => {
    server.use(
      http.get("https://itunes.apple.com/search", () =>
        HttpResponse.json({
          results: [
            {
              artistName: "Four Tet",
              collectionName: "Three",
              collectionViewUrl: "https://music.apple.com/es/album/three/1729172912?uo=4",
            },
          ],
        }),
      ),
      http.get("https://api.song.link/v1-alpha.1/links", () =>
        HttpResponse.json({
          linksByPlatform: {
            spotify: { url: "https://open.spotify.com/album/4tAlbumId123" },
            qobuz: { url: "https://open.qobuz.com/album/qobuzAlbumId999" },
          },
        }),
      ),
    );

    const spotifyUrl = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "album",
      artistName: "Four Tet",
      albumTitle: "Three",
    });
    expect(spotifyUrl).toBe("https://open.spotify.com/album/4tAlbumId123");

    const qobuzUrl = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "album",
      artistName: "Four Tet",
      albumTitle: "Three",
    });
    expect(qobuzUrl).toBe("https://open.qobuz.com/album/qobuzAlbumId999");
  });

  it("resolves Spotify and Qobuz artist URLs from MusicBrainz url-rels and falls back cleanly on miss", async () => {
    server.use(
      http.get("https://musicbrainz.org/ws/2/artist/:mbid", () =>
        HttpResponse.json({
          relations: [
            { url: { resource: "https://open.spotify.com/artist/7euL03R5" } },
            { url: { resource: "https://www.qobuz.com/es-es/interpreter/four-tet/12345" } },
          ],
        }),
      ),
    );

    const spotifyArtist = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "artist",
      artistName: "Four Tet",
      mbid: "mbid-four-tet",
    });
    expect(spotifyArtist).toBe("https://open.spotify.com/artist/7euL03R5");

    const qobuzArtist = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "artist",
      artistName: "Four Tet",
      mbid: "mbid-four-tet",
    });
    expect(qobuzArtist).toBe("https://www.qobuz.com/es-es/interpreter/four-tet/12345");

    // Without MBID, falls back cleanly to platform search URL
    const spotifyFallback = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "artist",
      artistName: "Unknown Act",
    });
    expect(spotifyFallback).toBe("https://open.spotify.com/search/Unknown%20Act");

    const qobuzFallback = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "artist",
      artistName: "Unknown Act",
    });
    expect(qobuzFallback).toBe("https://www.qobuz.com/es-es/search?q=Unknown%20Act");
  });
});
