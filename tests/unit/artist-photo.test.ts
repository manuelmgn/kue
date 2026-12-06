import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { resolveAlbumCoverCandidates, resolveArtistMedia } from "@/server/clients/artist-photo";
import { isDeezerPlaceholderUrl, searchDeezerArtistPhoto } from "@/server/clients/deezer";
import { setMusicBrainzMinInterval } from "@/server/clients/musicbrainz";

const server = setupServer();

beforeAll(() => {
  setMusicBrainzMinInterval(0);
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("server/clients/artist-photo (multi-source Vercel-safe detection)", () => {
  it("rejects Deezer placeholder silhouette URLs and quota error payloads", async () => {
    expect(
      isDeezerPlaceholderUrl(
        "https://cdn-images.dzcdn.net/images/artist//500x500-000000-80-0-0.jpg",
      ),
    ).toBe(true);
    expect(
      isDeezerPlaceholderUrl(
        "https://e-cdns-images.dzcdn.net/images/artist/d41d8cd98f00b204e9800998ecf8427e/500x500-000000-80-0-0.jpg",
      ),
    ).toBe(true);
    expect(
      isDeezerPlaceholderUrl(
        "https://cdn-images.dzcdn.net/images/artist/0d58cfbc90f2e776608bcdc0c45a4711/500x500-000000-80-0-0.jpg",
      ),
    ).toBe(false);

    server.use(
      http.get("https://api.deezer.com/search/artist", () =>
        HttpResponse.json({
          error: { type: "QuotaException", message: "Quota limit exceeded", code: 4 },
        }),
      ),
    );
    expect(await searchDeezerArtistPhoto("Radiohead")).toBeNull();

    server.use(
      http.get("https://api.deezer.com/search/artist", () =>
        HttpResponse.json({
          data: [
            {
              id: 777,
              name: "Obscure Act",
              picture_big: "https://cdn-images.dzcdn.net/images/artist//500x500-000000-80-0-0.jpg",
              picture_medium:
                "https://cdn-images.dzcdn.net/images/artist/d41d8cd98f00b204e9800998ecf8427e/250x250-000000-80-0-0.jpg",
            },
          ],
        }),
      ),
    );
    expect(await searchDeezerArtistPhoto("Obscure Act")).toEqual({
      deezerId: "777",
      imageUrl: null,
    });
  });

  it("falls back to TheAudioDB and Wikipedia thumbnail when Deezer is blocked on Vercel", async () => {
    server.use(
      http.get(
        "https://api.deezer.com/search/artist",
        () => new HttpResponse(null, { status: 403 }),
      ),
      http.get("https://www.theaudiodb.com/api/v1/json/123/artist-mb.php", () =>
        HttpResponse.json({
          artists: [
            {
              strArtist: "Radiohead",
              strMusicBrainzID: "a74b1b7f-71a5-4011-9441-d0b5e4122711",
              strArtistThumb: "https://r2.theaudiodb.com/images/media/artist/thumb/radiohead.jpg",
            },
          ],
        }),
      ),
      http.get("https://en.wikipedia.org/w/api.php", () =>
        HttpResponse.json(["Radiohead", ["Radiohead"], [""], [""]]),
      ),
      http.get("https://en.wikipedia.org/api/rest_v1/page/summary/:title", () =>
        HttpResponse.json({
          title: "Radiohead",
          type: "standard",
          extract: "Radiohead are an English rock band formed in Abingdon, Oxfordshire.",
          thumbnail: {
            source: "https://upload.wikimedia.org/wikipedia/commons/thumb/radiohead.jpg",
          },
        }),
      ),
    );

    const media = await resolveArtistMedia({
      artistName: "Radiohead",
      mbid: "a74b1b7f-71a5-4011-9441-d0b5e4122711",
    });

    expect(media.deezerId).toBeNull();
    expect(media.bio).toContain("English rock band");
    expect(media.photoCandidates).toEqual([
      "https://r2.theaudiodb.com/images/media/artist/thumb/radiohead.jpg",
      "https://upload.wikimedia.org/wikipedia/commons/thumb/radiohead.jpg",
    ]);
  });

  it("resolves Wikidata P18 + sitelinks via MusicBrainz url-rels when initial sources miss", async () => {
    server.use(
      http.get("https://api.deezer.com/search/artist", () => HttpResponse.json({ data: [] })),
      http.get("https://www.theaudiodb.com/api/v1/json/123/artist-mb.php", () =>
        HttpResponse.json({ artists: null }),
      ),
      http.get("https://www.theaudiodb.com/api/v1/json/123/search.php", () =>
        HttpResponse.json({ artists: null }),
      ),
      http.get("https://en.wikipedia.org/w/api.php", () => HttpResponse.json(["Arca", [], [], []])),
      http.get("https://es.wikipedia.org/w/api.php", () => HttpResponse.json(["Arca", [], [], []])),
      http.get("https://musicbrainz.org/ws/2/artist/:mbid", () =>
        HttpResponse.json({
          id: "mbid-arca",
          relations: [
            { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q16146787" } },
          ],
        }),
      ),
      http.get("https://www.wikidata.org/w/api.php", () =>
        HttpResponse.json({
          entities: {
            Q16146787: {
              claims: {
                P18: [{ mainsnak: { datavalue: { value: "Arca_live_2022.jpg" } } }],
              },
              sitelinks: {
                enwiki: { title: "Arca (musician)" },
              },
            },
          },
        }),
      ),
      http.get("https://en.wikipedia.org/api/rest_v1/page/summary/:title", ({ params }) => {
        if (params.title === "Arca (musician)") {
          return HttpResponse.json({
            title: "Arca (musician)",
            type: "standard",
            extract:
              "Alejandra Ghersi Rodríguez, known professionally as Arca, is a Venezuelan musician.",
          });
        }
        return new HttpResponse(null, { status: 404 });
      }),
    );

    const media = await resolveArtistMedia({
      artistName: "Arca",
      mbid: "mbid-arca",
    });

    expect(media.photoCandidates).toEqual([
      "https://commons.wikimedia.org/wiki/Special:FilePath/Arca_live_2022.jpg?width=600",
    ]);
    expect(media.bio).toContain("Alejandra Ghersi");
  });

  it("falls back to iTunes Search artwork for underground artists absent from portrait databases", async () => {
    server.use(
      http.get("https://api.deezer.com/search/artist", () => HttpResponse.json({ data: [] })),
      http.get("https://www.theaudiodb.com/api/v1/json/123/search.php", () =>
        HttpResponse.json({ artists: null }),
      ),
      http.get("https://en.wikipedia.org/w/api.php", () =>
        HttpResponse.json(["Nueve Desconocidos", [], [], []]),
      ),
      http.get("https://es.wikipedia.org/w/api.php", () =>
        HttpResponse.json(["Nueve Desconocidos", [], [], []]),
      ),
      http.get("https://itunes.apple.com/search", () =>
        HttpResponse.json({
          results: [
            {
              artistName: "Nueve Desconocidos",
              collectionName: "Primer Disco",
              artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/abc/100x100bb.jpg",
            },
          ],
        }),
      ),
    );

    const media = await resolveArtistMedia({
      artistName: "Nueve Desconocidos",
    });

    expect(media.photoCandidates).toEqual([
      "https://is1-ssl.mzstatic.com/image/thumb/Music/abc/600x600bb.jpg",
    ]);
  });

  it("provides Cover Art Archive and iTunes album cover fallbacks when Deezer fails", async () => {
    server.use(
      http.get(
        "https://api.deezer.com/search/album",
        () => new HttpResponse(null, { status: 403 }),
      ),
      http.get("https://itunes.apple.com/search", () =>
        HttpResponse.json({
          results: [
            {
              artistName: "Autechre",
              collectionName: "Amber",
              artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/amber/100x100bb.jpg",
            },
          ],
        }),
      ),
    );

    const covers = await resolveAlbumCoverCandidates({
      artistName: "Autechre",
      albumTitle: "Amber",
      releaseGroupMbid: "rg-amber-123",
    });

    expect(covers).toEqual([
      "https://is1-ssl.mzstatic.com/image/thumb/Music/amber/600x600bb.jpg",
      "https://coverartarchive.org/release-group/rg-amber-123/front-500",
    ]);
  });

  it("still appends a non-Deezer fallback when only Deezer returned a candidate", async () => {
    server.use(
      http.get("https://api.deezer.com/search/artist", () =>
        HttpResponse.json({
          data: [
            {
              id: 55,
              name: "Solo Deezer Act",
              picture_big:
                "https://cdn-images.dzcdn.net/images/artist/abcdef1234567890abcdef1234567890/500x500-000000-80-0-0.jpg",
            },
          ],
        }),
      ),
      http.get("https://www.theaudiodb.com/api/v1/json/123/search.php", () =>
        HttpResponse.json({ artists: null }),
      ),
      http.get("https://en.wikipedia.org/w/api.php", () =>
        HttpResponse.json(["Solo Deezer Act", [], [], []]),
      ),
      http.get("https://es.wikipedia.org/w/api.php", () =>
        HttpResponse.json(["Solo Deezer Act", [], [], []]),
      ),
      http.get("https://itunes.apple.com/search", () =>
        HttpResponse.json({
          results: [
            {
              artistName: "Solo Deezer Act",
              collectionName: "Debut",
              artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/solo/100x100bb.jpg",
            },
          ],
        }),
      ),
    );

    const media = await resolveArtistMedia({ artistName: "Solo Deezer Act" });
    expect(media.photoCandidates).toEqual([
      "https://cdn-images.dzcdn.net/images/artist/abcdef1234567890abcdef1234567890/500x500-000000-80-0-0.jpg",
      "https://is1-ssl.mzstatic.com/image/thumb/Music/solo/600x600bb.jpg",
    ]);
  });

  it("prioritizes MBID-grounded photo & bio over name-only homonym matches when preferMbidMedia is true", async () => {
    server.use(
      http.get("https://www.theaudiodb.com/api/v1/json/123/artist-mb.php", () =>
        HttpResponse.json({ artists: null }),
      ),
      http.get("https://musicbrainz.org/ws/2/artist/:mbid", () =>
        HttpResponse.json({
          id: "mbid-helen-us",
          relations: [
            { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q20979268" } },
          ],
        }),
      ),
      http.get("https://www.wikidata.org/w/api.php", () =>
        HttpResponse.json({
          entities: {
            Q20979268: {
              claims: {
                P18: [{ mainsnak: { datavalue: { value: "Helen_shoegaze_band.jpg" } } }],
              },
              sitelinks: {
                enwiki: { title: "Helen (American band)" },
              },
            },
          },
        }),
      ),
      http.get("https://en.wikipedia.org/api/rest_v1/page/summary/:title", ({ params }) => {
        if (params.title === "Helen (American band)") {
          return HttpResponse.json({
            title: "Helen (American band)",
            type: "standard",
            extract: "Helen is an American shoegaze band led by Liz Harris.",
          });
        }
        return new HttpResponse(null, { status: 404 });
      }),
    );

    const media = await resolveArtistMedia({
      artistName: "Helen",
      mbid: "mbid-helen-us",
      preferMbidMedia: true,
    });

    expect(media.photoCandidates).toEqual([
      "https://commons.wikimedia.org/wiki/Special:FilePath/Helen_shoegaze_band.jpg?width=600",
    ]);
    expect(media.bio).toContain("Liz Harris");
  });
});
