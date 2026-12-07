import { isExternalMediaUrl } from "@/domain/media-url";
import type { PrismaClient } from "@/generated/prisma/client";
import { resolveAlbumCoverCandidates, resolveArtistMedia } from "@/server/clients/artist-photo";
import { getDb } from "@/server/db";
import { deleteMediaFile, resolveExternalMediaUrl } from "@/server/media-storage";

export interface EntityMigrationStats {
  scanned: number;
  migrated: number;
  unresolved: number;
  skipped: number;
  errors: number;
}

export interface LegacyBlobArtworkCounts {
  artists: number;
  albums: number;
  total: number;
}

export interface MigrateBlobArtworkResult {
  dryRun: boolean;
  artists: EntityMigrationStats;
  albums: EntityMigrationStats;
  blobsDeleted: number;
  unresolvedArtistIds: string[];
  unresolvedAlbumIds: string[];
  erroredArtistIds: string[];
  erroredAlbumIds: string[];
  stoppedByDeadline: boolean;
}

export interface MigrateBlobArtworkProgress {
  entity: "artist" | "album";
  id: string;
  label: string;
  outcome: "migrated" | "unresolved" | "skipped" | "error";
  legacyPath: string;
  externalUrl?: string | null;
  error?: string;
}

export interface LegacyArtistRecord {
  id: string;
  name: string;
  mbid: string | null;
  bio: string | null;
  deezerId: string | null;
  imagePath: string | null;
}

export interface LegacyAlbumRecord {
  id: string;
  title: string;
  mbid: string | null;
  coverPath: string | null;
  artist: {
    name: string;
  };
}

export interface BlobMigrationDb {
  artist: {
    findMany(args: {
      where: {
        imageLocked: false;
        imagePath: { not: null };
        NOT: [{ imagePath: { startsWith: "https://" } }, { imagePath: { startsWith: "http://" } }];
        id?: { notIn: string[] };
      };
      select: {
        id: true;
        name: true;
        mbid: true;
        bio: true;
        deezerId: true;
        imagePath: true;
      };
      orderBy: { id: "asc" };
      take?: number;
    }): Promise<LegacyArtistRecord[]>;
    updateMany(args: {
      where: {
        id: string;
        imagePath: string;
        imageLocked: false;
      };
      data: {
        imagePath: string;
        deezerId?: string;
      };
    }): Promise<{ count: number }>;
  };
  album: {
    findMany(args: {
      where: {
        coverPath: { not: null };
        NOT: [{ coverPath: { startsWith: "https://" } }, { coverPath: { startsWith: "http://" } }];
        id?: { notIn: string[] };
      };
      select: {
        id: true;
        title: true;
        mbid: true;
        coverPath: true;
        artist: {
          select: {
            name: true;
          };
        };
      };
      orderBy: { id: "asc" };
      take?: number;
    }): Promise<LegacyAlbumRecord[]>;
    updateMany(args: {
      where: {
        id: string;
        coverPath: string;
      };
      data: {
        coverPath: string;
      };
    }): Promise<{ count: number }>;
  };
}

export interface MigrateBlobArtworkOptions {
  db?: PrismaClient | BlobMigrationDb;
  dryRun?: boolean;
  limit?: number;
  concurrency?: number;
  includeArtists?: boolean;
  includeAlbums?: boolean;
  excludeArtistIds?: ReadonlyArray<string>;
  excludeAlbumIds?: ReadonlyArray<string>;
  /** Epoch ms timestamp after which no new items are started. */
  deadlineMs?: number;
  mediaDir?: string;
  onProgress?: (event: MigrateBlobArtworkProgress) => void;
  resolveArtistMediaFn?: typeof resolveArtistMedia;
  resolveAlbumCoverCandidatesFn?: typeof resolveAlbumCoverCandidates;
  resolveExternalMediaUrlFn?: typeof resolveExternalMediaUrl;
  deleteMediaFileFn?: typeof deleteMediaFile;
}

function emptyStats(): EntityMigrationStats {
  return { scanned: 0, migrated: 0, unresolved: 0, skipped: 0, errors: 0 };
}

/**
 * Counts legacy relative artist photos (unlocked) and album covers still stored outside external
 * HTTPS URLs. Uses only database counts (zero Vercel Blob operations).
 */
export async function countLegacyBlobArtwork(
  options: {
    db?: PrismaClient;
    excludeArtistIds?: ReadonlyArray<string>;
    excludeAlbumIds?: ReadonlyArray<string>;
  } = {},
): Promise<LegacyBlobArtworkCounts> {
  const db = options.db ?? getDb();
  const excludeArtists = options.excludeArtistIds?.filter(Boolean) ?? [];
  const excludeAlbums = options.excludeAlbumIds?.filter(Boolean) ?? [];

  const [artists, albums] = await Promise.all([
    db.artist.count({
      where: {
        imageLocked: false,
        imagePath: { not: null },
        NOT: [{ imagePath: { startsWith: "https://" } }, { imagePath: { startsWith: "http://" } }],
        ...(excludeArtists.length > 0 ? { id: { notIn: excludeArtists } } : {}),
      },
    }),
    db.album.count({
      where: {
        coverPath: { not: null },
        NOT: [{ coverPath: { startsWith: "https://" } }, { coverPath: { startsWith: "http://" } }],
        ...(excludeAlbums.length > 0 ? { id: { notIn: excludeAlbums } } : {}),
      },
    }),
  ]);

  return { artists, albums, total: artists + albums };
}

async function resolveFirstExternalUrl(
  candidates: ReadonlyArray<string | null | undefined>,
  resolveUrl: typeof resolveExternalMediaUrl,
): Promise<string | null> {
  for (const url of candidates) {
    if (!url) {
      continue;
    }
    const resolved = await resolveUrl({ url });
    if (resolved) {
      return resolved;
    }
  }
  return null;
}

async function runWithConcurrency<T>(
  items: ReadonlyArray<T>,
  concurrency: number,
  shouldStop: () => boolean,
  worker: (item: T) => Promise<void>,
): Promise<boolean> {
  const limit = Math.max(1, Math.floor(concurrency));
  let index = 0;
  let stoppedEarly = false;

  async function next(): Promise<void> {
    while (index < items.length) {
      if (shouldStop()) {
        stoppedEarly = true;
        return;
      }
      const currentIndex = index;
      index += 1;
      const item = items[currentIndex];
      if (item !== undefined) {
        await worker(item);
      }
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  return stoppedEarly;
}

/**
 * Migrates legacy relative artist photos (`imageLocked = false`) and album covers stored in
 * Vercel Blob (`artists/...`, `albums/...`) to validated external `https://` URLs and removes
 * the superseded Blob objects via `del()`.
 *
 * Uses zero Vercel Blob Advanced Operations: keys are read from Postgres (never `list()`),
 * nothing is uploaded (`put()`), and `del()` is free on Vercel Blob.
 *
 * Never touches user avatars, festival logos, or admin-locked artist photos.
 */
export async function migrateLegacyBlobArtwork(
  options: MigrateBlobArtworkOptions = {},
): Promise<MigrateBlobArtworkResult> {
  const db = (options.db ?? getDb()) as BlobMigrationDb;
  const dryRun = options.dryRun ?? false;
  const concurrency = Math.max(1, Math.min(10, Math.floor(options.concurrency ?? 3)));
  const includeArtists = options.includeArtists ?? true;
  const includeAlbums = options.includeAlbums ?? true;
  const limit =
    typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
      ? Math.floor(options.limit)
      : undefined;
  const excludeArtists = options.excludeArtistIds?.filter(Boolean) ?? [];
  const excludeAlbums = options.excludeAlbumIds?.filter(Boolean) ?? [];
  const deadlineMs = options.deadlineMs;
  const isPastDeadline = () => deadlineMs !== undefined && Date.now() >= deadlineMs;

  const resolveArtist = options.resolveArtistMediaFn ?? resolveArtistMedia;
  const resolveAlbumCovers = options.resolveAlbumCoverCandidatesFn ?? resolveAlbumCoverCandidates;
  const resolveExternal = options.resolveExternalMediaUrlFn ?? resolveExternalMediaUrl;
  const deleteMedia = options.deleteMediaFileFn ?? deleteMediaFile;

  const artistsStats = emptyStats();
  const albumsStats = emptyStats();
  const unresolvedArtistIds: string[] = [];
  const unresolvedAlbumIds: string[] = [];
  const erroredArtistIds: string[] = [];
  const erroredAlbumIds: string[] = [];
  let blobsDeleted = 0;
  let stoppedByDeadline = false;

  if (includeArtists && !isPastDeadline()) {
    const candidateArtists = await db.artist.findMany({
      where: {
        imageLocked: false,
        imagePath: { not: null },
        NOT: [{ imagePath: { startsWith: "https://" } }, { imagePath: { startsWith: "http://" } }],
        ...(excludeArtists.length > 0 ? { id: { notIn: excludeArtists } } : {}),
      },
      select: {
        id: true,
        name: true,
        mbid: true,
        bio: true,
        deezerId: true,
        imagePath: true,
      },
      orderBy: { id: "asc" },
      ...(limit !== undefined ? { take: limit } : {}),
    });

    const legacyArtists = candidateArtists.filter(
      (artist): artist is typeof artist & { imagePath: string } =>
        Boolean(artist.imagePath && !isExternalMediaUrl(artist.imagePath)),
    );

    const stopped = await runWithConcurrency(
      legacyArtists,
      concurrency,
      isPastDeadline,
      async (artist) => {
        artistsStats.scanned += 1;
        const legacyPath = artist.imagePath;
        try {
          const media = await resolveArtist({
            artistName: artist.name,
            mbid: artist.mbid,
            existingBio: artist.bio,
          });
          const externalUrl = await resolveFirstExternalUrl(media.photoCandidates, resolveExternal);
          if (!externalUrl) {
            artistsStats.unresolved += 1;
            unresolvedArtistIds.push(artist.id);
            options.onProgress?.({
              entity: "artist",
              id: artist.id,
              label: artist.name,
              outcome: "unresolved",
              legacyPath,
              externalUrl: null,
            });
            return;
          }

          if (!dryRun) {
            const updated = await db.artist.updateMany({
              where: {
                id: artist.id,
                imagePath: legacyPath,
                imageLocked: false,
              },
              data: {
                imagePath: externalUrl,
                ...(media.deezerId && !artist.deezerId ? { deezerId: media.deezerId } : {}),
              },
            });

            if (updated.count === 0) {
              artistsStats.skipped += 1;
              options.onProgress?.({
                entity: "artist",
                id: artist.id,
                label: artist.name,
                outcome: "skipped",
                legacyPath,
                externalUrl,
              });
              return;
            }

            await deleteMedia(legacyPath, options.mediaDir);
            blobsDeleted += 1;
          }

          artistsStats.migrated += 1;
          options.onProgress?.({
            entity: "artist",
            id: artist.id,
            label: artist.name,
            outcome: "migrated",
            legacyPath,
            externalUrl,
          });
        } catch (err: unknown) {
          artistsStats.errors += 1;
          erroredArtistIds.push(artist.id);
          options.onProgress?.({
            entity: "artist",
            id: artist.id,
            label: artist.name,
            outcome: "error",
            legacyPath,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );
    if (stopped) {
      stoppedByDeadline = true;
    }
  }

  if (includeAlbums && !stoppedByDeadline && !isPastDeadline()) {
    const candidateAlbums = await db.album.findMany({
      where: {
        coverPath: { not: null },
        NOT: [{ coverPath: { startsWith: "https://" } }, { coverPath: { startsWith: "http://" } }],
        ...(excludeAlbums.length > 0 ? { id: { notIn: excludeAlbums } } : {}),
      },
      select: {
        id: true,
        title: true,
        mbid: true,
        coverPath: true,
        artist: {
          select: {
            name: true,
          },
        },
      },
      orderBy: { id: "asc" },
      ...(limit !== undefined ? { take: limit } : {}),
    });

    const legacyAlbums = candidateAlbums.filter(
      (album): album is typeof album & { coverPath: string } =>
        Boolean(album.coverPath && !isExternalMediaUrl(album.coverPath)),
    );

    const stopped = await runWithConcurrency(
      legacyAlbums,
      concurrency,
      isPastDeadline,
      async (album) => {
        albumsStats.scanned += 1;
        const legacyPath = album.coverPath;
        const label = `${album.artist.name} — ${album.title}`;
        try {
          const candidates = await resolveAlbumCovers({
            artistName: album.artist.name,
            albumTitle: album.title,
            releaseGroupMbid: album.mbid,
          });
          const externalUrl = await resolveFirstExternalUrl(candidates, resolveExternal);
          if (!externalUrl) {
            albumsStats.unresolved += 1;
            unresolvedAlbumIds.push(album.id);
            options.onProgress?.({
              entity: "album",
              id: album.id,
              label,
              outcome: "unresolved",
              legacyPath,
              externalUrl: null,
            });
            return;
          }

          if (!dryRun) {
            const updated = await db.album.updateMany({
              where: {
                id: album.id,
                coverPath: legacyPath,
              },
              data: {
                coverPath: externalUrl,
              },
            });

            if (updated.count === 0) {
              albumsStats.skipped += 1;
              options.onProgress?.({
                entity: "album",
                id: album.id,
                label,
                outcome: "skipped",
                legacyPath,
                externalUrl,
              });
              return;
            }

            await deleteMedia(legacyPath, options.mediaDir);
            blobsDeleted += 1;
          }

          albumsStats.migrated += 1;
          options.onProgress?.({
            entity: "album",
            id: album.id,
            label,
            outcome: "migrated",
            legacyPath,
            externalUrl,
          });
        } catch (err: unknown) {
          albumsStats.errors += 1;
          erroredAlbumIds.push(album.id);
          options.onProgress?.({
            entity: "album",
            id: album.id,
            label,
            outcome: "error",
            legacyPath,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );
    if (stopped) {
      stoppedByDeadline = true;
    }
  } else if (includeAlbums && isPastDeadline()) {
    stoppedByDeadline = true;
  }

  return {
    dryRun,
    artists: artistsStats,
    albums: albumsStats,
    blobsDeleted,
    unresolvedArtistIds,
    unresolvedAlbumIds,
    erroredArtistIds,
    erroredAlbumIds,
    stoppedByDeadline,
  };
}
