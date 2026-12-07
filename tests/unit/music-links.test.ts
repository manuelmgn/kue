import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { clearMusicLinkCache, resolveExternalMusicLink } from "@/server/clients/music-links";

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  clearMusicLinkCache();
  delete process.env.SPOTIFY_CLIENT_ID;
  delete process.env.SPOTIFY_CLIENT_SECRET;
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

  it("resolves direct open.qobuz.com artist and album deep links from Qobuz search", async () => {
    server.use(
      http.get("https://www.qobuz.com/es-es/search/artists/:query", () =>
        HttpResponse.text(
          '<a href="/es-es/interpreter/tim-hacker/31059443">Tim Hacker</a>' +
            '<a href="/es-es/interpreter/tim-hecker/919093">Tim Hecker</a>',
        ),
      ),
      http.get("https://www.qobuz.com/es-es/search/albums/:query", () =>
        HttpResponse.text(
          '<a href="/es-es/album/other-album/11111">Other</a>' +
            '<a href="/es-es/album/virgins-tim-hecker/0888002933348">Virgins</a>',
        ),
      ),
    );

    const qobuzArtist = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "artist",
      artistName: "Tim Hecker",
    });
    expect(qobuzArtist).toBe("https://open.qobuz.com/artist/919093");

    const qobuzAlbum = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "album",
      artistName: "Tim Hecker",
      albumTitle: "Virgins",
    });
    expect(qobuzAlbum).toBe("https://open.qobuz.com/album/0888002933348");
  });

  it("resolves Spotify artist via Wikidata P1902 and Spotify album via MusicBrainz release-group", async () => {
    server.use(
      http.get("https://www.wikidata.org/w/api.php", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("action") === "wbsearchentities") {
          return HttpResponse.json({
            search: [{ id: "Q3068648", label: "Tim Hecker" }],
          });
        }
        return HttpResponse.json({
          entities: {
            Q3068648: {
              labels: { en: { value: "Tim Hecker" } },
              claims: {
                P434: [
                  {
                    mainsnak: {
                      datavalue: { value: "c7ee3bc9-780c-42c0-91e9-4cd70ad692d3" },
                    },
                  },
                ],
                P1902: [{ mainsnak: { datavalue: { value: "1qiwaJwjKod5WhcYZ76O1B" } } }],
              },
            },
          },
        });
      }),
      http.get("https://musicbrainz.org/ws/2/release", () =>
        HttpResponse.json({
          releases: [
            {
              relations: [
                { url: { resource: "https://open.spotify.com/album/3e7vtj3aCTjrSqwpGPXPQv" } },
              ],
            },
          ],
        }),
      ),
    );

    const spotifyArtist = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "artist",
      artistName: "Tim Hecker",
    });
    expect(spotifyArtist).toBe("https://open.spotify.com/artist/1qiwaJwjKod5WhcYZ76O1B");

    const spotifyAlbum = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "album",
      artistName: "Tim Hecker",
      albumTitle: "Virgins",
      albumMbid: "rg-virgins-123",
    });
    expect(spotifyAlbum).toBe("https://open.spotify.com/album/3e7vtj3aCTjrSqwpGPXPQv");
  });

  it("uses Spotify Web API when SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are configured", async () => {
    process.env.SPOTIFY_CLIENT_ID = "test-client-id";
    process.env.SPOTIFY_CLIENT_SECRET = "test-client-secret";

    server.use(
      http.post("https://accounts.spotify.com/api/token", () =>
        HttpResponse.json({ access_token: "tok-123", expires_in: 3600 }),
      ),
      http.get("https://api.spotify.com/v1/search", () =>
        HttpResponse.json({
          albums: {
            items: [
              {
                name: "Three",
                artists: [{ name: "Four Tet" }],
                external_urls: { spotify: "https://open.spotify.com/album/4tThreeId999" },
              },
            ],
          },
        }),
      ),
    );

    const spotifyAlbum = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "album",
      artistName: "Four Tet",
      albumTitle: "Three",
    });
    expect(spotifyAlbum).toBe("https://open.spotify.com/album/4tThreeId999");
  });

  it("falls back to clean platform search URLs when upstream lookups miss", async () => {
    server.use(
      http.get("https://www.wikidata.org/w/api.php", () => HttpResponse.json({ search: [] })),
      http.get("https://www.qobuz.com/es-es/search/artists/:query", () =>
        HttpResponse.text("<html>no matches</html>"),
      ),
    );

    const spotifyFallback = await resolveExternalMusicLink({
      platform: "spotify",
      kind: "artist",
      artistName: "Unknown Act",
    });
    expect(spotifyFallback).toBe("https://open.spotify.com/search/Unknown%20Act/artists");

    const qobuzFallback = await resolveExternalMusicLink({
      platform: "qobuz",
      kind: "artist",
      artistName: "Unknown Act",
    });
    expect(qobuzFallback).toBe("https://www.qobuz.com/es-es/search/artists/Unknown%20Act");
  });
});
