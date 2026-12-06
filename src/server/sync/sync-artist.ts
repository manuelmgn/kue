import {
  computeNextPhotoAttemptAt,
  computeNextPhotoRefreshAt,
  isPhotoRefreshDue,
} from "@/domain/photo-retry";
import { type Artist, Prisma, type PrismaClient } from "@/generated/prisma/client";
import { artistCacheTag, invalidateCatalogCache } from "@/server/cache/runtime-cache";
import { resolveAlbumCoverCandidates, resolveArtistMedia } from "@/server/clients/artist-photo";
import {
  ExternalApiError,
  fetchMusicBrainzReleaseGroups,
  type NormalizedReleaseGroup,
  searchMusicBrainzArtists,
} from "@/server/clients/musicbrainz";
import { fetchWikipediaBio } from "@/server/clients/wikipedia";
import { getDb } from "@/server/db";
import {
  deleteMediaFile,
  downloadAndSaveMedia,
  isVercelBlobEnabled,
  type MediaBucket,
  resolveExternalMediaUrl,
} from "@/server/media-storage";

export interface SyncArtistOptions {
  db?: PrismaClient;
  mediaDir?: string;
  /** Search the photo even if the artist already has one / an admin uploaded it. */
  forcePhoto?: boolean;
  /** Prioritize MBID-grounded photo/bio sources over name-only searches (e.g. after disambiguation). */
  preferMbidMedia?: boolean;
}

interface SyncContext {
  db: PrismaClient;
  mediaDir: string | undefined;
}

async function saveFirstAvailableImage(
  ctx: SyncContext,
  urls: ReadonlyArray<string | null | undefined>,
  bucket: MediaBucket,
  baseName: string,
): Promise<string | null> {
  // On Vercel, keep Blob exclusively for user/admin uploads (avatars, logos, manual artist photos)
  // and reference auto-synced CDN artwork by its validated external HTTPS URL.
  const useExternalUrls = isVercelBlobEnabled(ctx.mediaDir);
  for (const url of urls) {
    if (!url) {
      continue;
    }
    const saved = useExternalUrls
      ? await resolveExternalMediaUrl({ url })
      : await downloadAndSaveMedia({
          url,
          bucket,
          baseName,
          ...(ctx.mediaDir ? { mediaDir: ctx.mediaDir } : {}),
        });
    if (saved) {
      return saved;
    }
  }
  return null;
}

async function resolveIdentity(
  ctx: SyncContext,
  artist: Artist,
): Promise<{ mbid: string | null; country: string | null }> {
  if (artist.mbid) {
    return { mbid: artist.mbid, country: artist.country };
  }

  const [top] = await searchMusicBrainzArtists(artist.name, 5);
  if (!top) {
    return { mbid: null, country: artist.country };
  }

  const owner = await ctx.db.artist.findUnique({ where: { mbid: top.id }, select: { id: true } });
  const mbid = !owner || owner.id === artist.id ? top.id : null;
  return { mbid, country: mbid ? (top.country ?? artist.country) : artist.country };
}

async function isIdentityUnchanged(ctx: SyncContext, artistId: string, mbid: string | null) {
  const current = await ctx.db.artist.findUnique({
    where: { id: artistId },
    select: { mbid: true },
  });
  return current !== null && current.mbid === mbid;
}

/**
 * Upserts the fresh discography, downloads missing covers, and prunes stale releases that are
 * no longer part of the artist's shelf — unless any user pinned them or attached a custom URL.
 */
async function syncAlbums(
  ctx: SyncContext,
  artist: Pick<Artist, "id" | "name">,
  expectedMbid: string | null,
  releaseGroups: ReadonlyArray<NormalizedReleaseGroup>,
): Promise<void> {
  if (!(await isIdentityUnchanged(ctx, artist.id, expectedMbid))) {
    return;
  }

  const freshMbids = new Set(releaseGroups.map((rg) => rg.mbid));
  const existing = await ctx.db.album.findMany({
    where: { artistId: artist.id },
    include: {
      userStates: {
        where: {
          OR: [{ isPinned: true }, { customUrl: { not: null } }],
        },
        select: { userId: true },
        take: 1,
      },
    },
  });

  const stale = existing.filter(
    (album) =>
      (album.mbid === null || !freshMbids.has(album.mbid)) && album.userStates.length === 0,
  );
  if (stale.length > 0) {
    if (!(await isIdentityUnchanged(ctx, artist.id, expectedMbid))) {
      return;
    }
    await ctx.db.album.deleteMany({ where: { id: { in: stale.map((album) => album.id) } } });
    await Promise.all(stale.map((album) => deleteMediaFile(album.coverPath, ctx.mediaDir)));
  }

  for (const rg of releaseGroups) {
    if (!(await isIdentityUnchanged(ctx, artist.id, expectedMbid))) {
      return;
    }
    const data = {
      title: rg.title,
      releaseYear: rg.releaseYear,
      releaseType: rg.releaseType,
      artistCredit: rg.artistCredit,
      creditedArtistMbids: JSON.stringify(rg.creditedArtistMbids),
    };
    const album = await ctx.db.album.upsert({
      where: { artistId_mbid: { artistId: artist.id, mbid: rg.mbid } },
      update: data,
      create: { artistId: artist.id, mbid: rg.mbid, ...data },
    });

    if (album.coverPath) {
      continue;
    }

    const coverCandidates = await resolveAlbumCoverCandidates({
      artistName: artist.name,
      albumTitle: rg.title,
      releaseGroupMbid: rg.mbid,
    });
    const savedCover = await saveFirstAvailableImage(ctx, coverCandidates, "albums", album.id);
    if (savedCover) {
      if (!(await isIdentityUnchanged(ctx, artist.id, expectedMbid))) {
        await deleteMediaFile(savedCover, ctx.mediaDir);
        return;
      }
      await ctx.db.album.update({ where: { id: album.id }, data: { coverPath: savedCover } });
    }
  }
}

export async function syncArtist(artistId: string, options: SyncArtistOptions = {}): Promise<void> {
  const ctx: SyncContext = { db: options.db ?? getDb(), mediaDir: options.mediaDir };

  const artist = await ctx.db.artist.findUnique({ where: { id: artistId } });
  if (!artist) {
    return;
  }

  await ctx.db.artist.update({
    where: { id: artistId },
    data: { syncStatus: "SYNCING", syncError: null },
  });

  let expectedMbid: string | null = artist.mbid;
  // MusicBrainz is rate-limited on shared cloud IPs: its failure must not block photos/bio.
  let musicBrainzUnavailable = false;

  try {
    let identity: { mbid: string | null; country: string | null };
    try {
      identity = await resolveIdentity(ctx, artist);
    } catch (err: unknown) {
      if (!(err instanceof ExternalApiError)) {
        throw err;
      }
      musicBrainzUnavailable = true;
      identity = { mbid: artist.mbid, country: artist.country };
    }
    if (identity.mbid !== artist.mbid || identity.country !== artist.country) {
      try {
        const { count } = await ctx.db.artist.updateMany({
          where: { id: artistId, mbid: artist.mbid },
          data: { mbid: identity.mbid, country: identity.country },
        });
        if (count === 0) {
          return;
        }
        expectedMbid = identity.mbid;
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          identity = { mbid: null, country: artist.country };
          expectedMbid = artist.mbid;
        } else {
          throw err;
        }
      }
    }

    let releaseGroups: NormalizedReleaseGroup[] | null = null;
    if (identity.mbid && !musicBrainzUnavailable) {
      try {
        releaseGroups = await fetchMusicBrainzReleaseGroups(identity.mbid);
      } catch (err: unknown) {
        if (!(err instanceof ExternalApiError)) {
          throw err;
        }
        musicBrainzUnavailable = true;
      }
    }

    // Never re-search an admin-locked photo automatically. An existing auto-synced photo is
    // only refreshed once 1 year has elapsed (unless forced by an admin).
    const now = new Date();
    const shouldRefreshExistingPhoto = isPhotoRefreshDue(artist, now);
    const skipPhoto =
      !options.forcePhoto &&
      (artist.imageLocked || (artist.imagePath !== null && !shouldRefreshExistingPhoto));
    let resolvedMedia: { deezerId: string | null; bio: string | null; photoCandidates: string[] } =
      {
        deezerId: null,
        bio: null,
        photoCandidates: [],
      };
    let savedPhoto: string | null = null;
    if (skipPhoto) {
      if (!artist.bio) {
        resolvedMedia.bio = await fetchWikipediaBio(artist.name);
      }
    } else {
      resolvedMedia = await resolveArtistMedia({
        artistName: artist.name,
        mbid: identity.mbid,
        existingBio: artist.bio,
        ...(options.preferMbidMedia ? { preferMbidMedia: true } : {}),
      });
      savedPhoto = await saveFirstAvailableImage(
        ctx,
        resolvedMedia.photoCandidates,
        "artists",
        artist.id,
      );
    }
    if (!(await isIdentityUnchanged(ctx, artistId, expectedMbid))) {
      await deleteMediaFile(savedPhoto, ctx.mediaDir);
      return;
    }

    // Retry / refresh schedule:
    // - Photo saved (or refresh attempted while artist already has one) -> next attempt in 1 year.
    // - Existing unlocked photo skipped with no schedule yet -> backfill 1-year schedule.
    // - Missing photo failed search -> 1st miss: next day; 2nd and later misses: once a month.
    const policyNow = new Date();
    let photoPolicy: Prisma.ArtistUpdateManyMutationInput = {};
    if (savedPhoto) {
      photoPolicy = {
        imageLocked: false,
        photoFailures: 0,
        photoNextAttemptAt: computeNextPhotoRefreshAt(policyNow),
      };
    } else if (!skipPhoto && artist.imagePath === null) {
      const failures = artist.photoFailures + 1;
      photoPolicy = {
        photoFailures: failures,
        photoNextAttemptAt: computeNextPhotoAttemptAt(failures, policyNow),
      };
    } else if (!skipPhoto && artist.imagePath !== null) {
      photoPolicy = {
        photoFailures: 0,
        photoNextAttemptAt: computeNextPhotoRefreshAt(policyNow),
      };
    } else if (
      skipPhoto &&
      !artist.imageLocked &&
      artist.imagePath !== null &&
      artist.photoNextAttemptAt === null
    ) {
      photoPolicy = {
        photoNextAttemptAt: computeNextPhotoRefreshAt(artist.syncedAt ?? policyNow),
      };
    }

    const updated = await ctx.db.artist.updateMany({
      where: { id: artistId, mbid: expectedMbid },
      data: {
        deezerId: resolvedMedia.deezerId ?? artist.deezerId,
        bio: resolvedMedia.bio ?? artist.bio,
        imagePath: savedPhoto ?? artist.imagePath,
        ...photoPolicy,
      },
    });
    if (updated.count === 0) {
      await deleteMediaFile(savedPhoto, ctx.mediaDir);
      return;
    }

    if (savedPhoto && artist.imagePath && artist.imagePath !== savedPhoto) {
      await deleteMediaFile(artist.imagePath, ctx.mediaDir);
    }

    if (releaseGroups) {
      await syncAlbums(ctx, artist, expectedMbid, releaseGroups);
    }

    await ctx.db.artist.updateMany({
      where: { id: artistId, mbid: expectedMbid },
      data: musicBrainzUnavailable
        ? {
            syncStatus: "FAILED",
            syncError:
              "MusicBrainz no disponible (límite de peticiones): foto y bio guardadas; reintenta para completar discografía",
          }
        : { syncStatus: "SYNCED", syncError: null, syncedAt: new Date() },
    });
    if (!options.db) {
      await invalidateCatalogCache([artistCacheTag(artistId)]);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Error desconocido al sincronizar";
    await ctx.db.artist
      .updateMany({
        where: { id: artistId, mbid: expectedMbid },
        data: { syncStatus: "FAILED", syncError: message.slice(0, 500) },
      })
      .catch(() => undefined);
    if (!options.db) {
      await invalidateCatalogCache([artistCacheTag(artistId)]).catch(() => undefined);
    }
    throw error;
  }
}
