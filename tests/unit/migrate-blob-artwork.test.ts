import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { migrateLegacyBlobArtwork } from "@/server/sync/migrate-blob-artwork";

interface MockArtistRow {
  id: string;
  name: string;
  mbid: string | null;
  bio: string | null;
  deezerId: string | null;
  imagePath: string | null;
}

interface MockAlbumRow {
  id: string;
  title: string;
  mbid: string | null;
  coverPath: string | null;
  artist: { name: string };
}

function createMockDb(options: {
  artists?: MockArtistRow[];
  albums?: MockAlbumRow[];
  artistUpdateCount?: number;
  albumUpdateCount?: number;
}) {
  const artistFindMany = vi.fn().mockResolvedValue(options.artists ?? []);
  const artistUpdateMany = vi.fn().mockResolvedValue({ count: options.artistUpdateCount ?? 1 });
  const albumFindMany = vi.fn().mockResolvedValue(options.albums ?? []);
  const albumUpdateMany = vi.fn().mockResolvedValue({ count: options.albumUpdateCount ?? 1 });

  const db = {
    artist: {
      findMany: artistFindMany,
      updateMany: artistUpdateMany,
    },
    album: {
      findMany: albumFindMany,
      updateMany: albumUpdateMany,
    },
  } as unknown as PrismaClient;

  return { db, artistFindMany, artistUpdateMany, albumFindMany, albumUpdateMany };
}

describe("server/sync/migrate-blob-artwork", () => {
  it("migrates legacy artist photos and album covers to external HTTPS URLs and deletes old blobs", async () => {
    const { db, artistUpdateMany, albumUpdateMany } = createMockDb({
      artists: [
        {
          id: "art_1",
          name: "Autechre",
          mbid: "mbid-1",
          bio: "Electronic duo",
          deezerId: null,
          imagePath: "artists/art_1-abc1234567.webp",
        },
        {
          id: "art_2",
          name: "Unknown Local Act",
          mbid: null,
          bio: null,
          deezerId: null,
          imagePath: "artists/art_2-def1234567.webp",
        },
      ],
      albums: [
        {
          id: "alb_1",
          title: "Amber",
          mbid: "rg-1",
          coverPath: "albums/alb_1-1112223334.webp",
          artist: { name: "Autechre" },
        },
      ],
    });

    const resolveArtistMediaFn = vi.fn(async ({ artistName }: { artistName: string }) => {
      if (artistName === "Autechre") {
        return {
          deezerId: "dz-42",
          bio: "Electronic duo",
          photoCandidates: [
            "https://cdn.example.com/broken.jpg",
            "https://cdn.example.com/autechre.jpg",
          ],
        };
      }
      return { deezerId: null, bio: null, photoCandidates: [] };
    });

    const resolveAlbumCoverCandidatesFn = vi.fn(async () => ["https://cdn.example.com/amber.jpg"]);

    const resolveExternalMediaUrlFn = vi.fn(async ({ url }: { url: string }) => {
      if (url.includes("broken")) {
        return null;
      }
      return url;
    });

    const deleteMediaFileFn = vi.fn(async () => undefined);

    const result = await migrateLegacyBlobArtwork({
      db,
      resolveArtistMediaFn,
      resolveAlbumCoverCandidatesFn,
      resolveExternalMediaUrlFn,
      deleteMediaFileFn,
    });

    expect(result).toEqual({
      dryRun: false,
      artists: { scanned: 2, migrated: 1, unresolved: 1, skipped: 0, errors: 0 },
      albums: { scanned: 1, migrated: 1, unresolved: 0, skipped: 0, errors: 0 },
      blobsDeleted: 2,
      unresolvedArtistIds: ["art_2"],
      unresolvedAlbumIds: [],
      erroredArtistIds: [],
      erroredAlbumIds: [],
      stoppedByDeadline: false,
    });

    expect(artistUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "art_1",
        imagePath: "artists/art_1-abc1234567.webp",
        imageLocked: false,
      },
      data: {
        imagePath: "https://cdn.example.com/autechre.jpg",
        deezerId: "dz-42",
      },
    });

    expect(albumUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "alb_1",
        coverPath: "albums/alb_1-1112223334.webp",
      },
      data: {
        coverPath: "https://cdn.example.com/amber.jpg",
      },
    });

    // Unresolved artist's blob must NOT be deleted.
    expect(deleteMediaFileFn).toHaveBeenCalledTimes(2);
    expect(deleteMediaFileFn).toHaveBeenCalledWith("artists/art_1-abc1234567.webp", undefined);
    expect(deleteMediaFileFn).toHaveBeenCalledWith("albums/alb_1-1112223334.webp", undefined);
  });

  it("performs no DB updates or blob deletions in dryRun mode", async () => {
    const { db, artistUpdateMany, albumUpdateMany } = createMockDb({
      artists: [
        {
          id: "art_1",
          name: "Boards of Canada",
          mbid: "mbid-boc",
          bio: null,
          deezerId: "dz-99",
          imagePath: "artists/art_1-aaa1112223.webp",
        },
      ],
      albums: [
        {
          id: "alb_1",
          title: "Geogaddi",
          mbid: "rg-geo",
          coverPath: "albums/alb_1-bbb1112223.webp",
          artist: { name: "Boards of Canada" },
        },
      ],
    });

    const deleteMediaFileFn = vi.fn(async () => undefined);

    const result = await migrateLegacyBlobArtwork({
      db,
      dryRun: true,
      resolveArtistMediaFn: vi.fn(async () => ({
        deezerId: "dz-99",
        bio: null,
        photoCandidates: ["https://cdn.example.com/boc.jpg"],
      })),
      resolveAlbumCoverCandidatesFn: vi.fn(async () => ["https://cdn.example.com/geo.jpg"]),
      resolveExternalMediaUrlFn: vi.fn(async ({ url }: { url: string }) => url),
      deleteMediaFileFn,
    });

    expect(result).toEqual({
      dryRun: true,
      artists: { scanned: 1, migrated: 1, unresolved: 0, skipped: 0, errors: 0 },
      albums: { scanned: 1, migrated: 1, unresolved: 0, skipped: 0, errors: 0 },
      blobsDeleted: 0,
      unresolvedArtistIds: [],
      unresolvedAlbumIds: [],
      erroredArtistIds: [],
      erroredAlbumIds: [],
      stoppedByDeadline: false,
    });
    expect(artistUpdateMany).not.toHaveBeenCalled();
    expect(albumUpdateMany).not.toHaveBeenCalled();
    expect(deleteMediaFileFn).not.toHaveBeenCalled();
  });

  it("does not delete a blob if the DB record changed concurrently (updateMany count === 0)", async () => {
    const { db } = createMockDb({
      artists: [
        {
          id: "art_1",
          name: "Aphex Twin",
          mbid: "mbid-at",
          bio: null,
          deezerId: null,
          imagePath: "artists/art_1-old.webp",
        },
      ],
      artistUpdateCount: 0,
    });

    const deleteMediaFileFn = vi.fn(async () => undefined);

    const result = await migrateLegacyBlobArtwork({
      db,
      includeAlbums: false,
      resolveArtistMediaFn: vi.fn(async () => ({
        deezerId: null,
        bio: null,
        photoCandidates: ["https://cdn.example.com/aphex.jpg"],
      })),
      resolveExternalMediaUrlFn: vi.fn(async ({ url }: { url: string }) => url),
      deleteMediaFileFn,
    });

    expect(result.artists).toEqual({
      scanned: 1,
      migrated: 0,
      unresolved: 0,
      skipped: 1,
      errors: 0,
    });
    expect(result.blobsDeleted).toBe(0);
    expect(deleteMediaFileFn).not.toHaveBeenCalled();
  });

  it("isolates per-item errors and continues migrating remaining records", async () => {
    const { db } = createMockDb({
      albums: [
        {
          id: "alb_fail",
          title: "Broken",
          mbid: null,
          coverPath: "albums/alb_fail-111.webp",
          artist: { name: "Artist" },
        },
        {
          id: "alb_ok",
          title: "Valid",
          mbid: "rg-ok",
          coverPath: "albums/alb_ok-222.webp",
          artist: { name: "Artist" },
        },
      ],
    });

    const deleteMediaFileFn = vi.fn(async () => undefined);

    const result = await migrateLegacyBlobArtwork({
      db,
      includeArtists: false,
      resolveAlbumCoverCandidatesFn: vi.fn(async ({ albumTitle }: { albumTitle: string }) => {
        if (albumTitle === "Broken") {
          throw new Error("Upstream timeout");
        }
        return ["https://cdn.example.com/valid.jpg"];
      }),
      resolveExternalMediaUrlFn: vi.fn(async ({ url }: { url: string }) => url),
      deleteMediaFileFn,
    });

    expect(result.albums).toEqual({
      scanned: 2,
      migrated: 1,
      unresolved: 0,
      skipped: 0,
      errors: 1,
    });
    expect(result.blobsDeleted).toBe(1);
    expect(result.erroredAlbumIds).toEqual(["alb_fail"]);
    expect(deleteMediaFileFn).toHaveBeenCalledWith("albums/alb_ok-222.webp", undefined);
  });

  it("stops early without starting new items when deadlineMs is already reached", async () => {
    const { db, artistFindMany, albumFindMany } = createMockDb({
      artists: [
        {
          id: "art_1",
          name: "Autechre",
          mbid: null,
          bio: null,
          deezerId: null,
          imagePath: "artists/art_1-old.webp",
        },
      ],
    });

    const result = await migrateLegacyBlobArtwork({
      db,
      deadlineMs: Date.now() - 1_000,
    });

    expect(result.stoppedByDeadline).toBe(true);
    expect(result.artists.scanned).toBe(0);
    expect(artistFindMany).not.toHaveBeenCalled();
    expect(albumFindMany).not.toHaveBeenCalled();
  });
});
