import type { FriendArtistReviewDTO, GlobalArtistSearchItemDTO } from "@/components/features/types";
import { normalizeArtistName } from "@/domain/artist-matching";
import { DomainError } from "@/domain/errors";
import { normalizeLegacyEntryState, sortAlbumsForShelf } from "@/domain/rating";
import {
  type ArtistStatus,
  type DisambiguateArtistInput,
  disambiguateArtistSchema,
  type UpdateAlbumCustomUrlInput,
  type UpdateAlbumPinInput,
  type UpdateArtistNotesInput,
  type UpdateArtistRatingInput,
  updateAlbumCustomUrlSchema,
  updateAlbumPinSchema,
  updateArtistNotesSchema,
  updateArtistRatingSchema,
} from "@/domain/schemas";
import type {
  ArtistStatus as PrismaArtistStatus,
  PrismaClient,
  ReleaseType,
  SyncStatus,
} from "@/generated/prisma/client";
import {
  artistCacheTag,
  CATALOG_CACHE_TAG,
  invalidateCatalogCache,
  invalidateUserLineupCache,
  isRuntimeCacheEnabled,
  runtimeCacheGet,
  scheduleRuntimeCacheSet,
  userLineupCacheTag,
} from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { deleteMediaFile, processAndSaveArtistPhoto } from "@/server/media-storage";
import { getAcceptedFriendIds } from "@/server/services/friends";
import { getSyncQueue, type SyncQueue } from "@/server/sync/queue";

const ARTIST_DETAIL_CACHE_TTL_S = 60;

interface ArtistDetailAlbumRow {
  id: string;
  title: string;
  release_year: number | null;
  release_type: ReleaseType;
  cover_path: string | null;
  is_pinned: boolean | number | null;
  custom_url: string | null;
}

interface ArtistDetailEntryRow {
  entry_id: string;
  edition_id: string;
  edition_slug: string;
  edition_year: number;
  festival_slug: string;
  festival_name: string;
  billing_name: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  set_time: string | null;
  pre_rating: number | null;
  entry_status: PrismaArtistStatus | null;
  live_rating: number | null;
  live_notes: string | null;
  artists_count: number | null;
  in_my_festivals: string | null;
}

export interface ArtistDetailResult {
  id: string;
  name: string;
  mbid: string | null;
  country: string | null;
  bio: string | null;
  imagePath: string | null;
  rating: number | null;
  notes: string;
  syncStatus: SyncStatus;
  syncError: string | null;
  albums: Array<{
    id: string;
    title: string;
    releaseYear: number | null;
    releaseType: ReleaseType;
    coverPath: string | null;
    isPinned: boolean;
    customUrl: string | null;
  }>;
  festivals: Array<{
    entryId: string;
    festivalId: string;
    festivalSlug: string;
    festivalBrandSlug: string;
    festivalName: string;
    festivalYear: number;
    billingName: string;
    subtitle: string | null;
    day: string | null;
    stage: string | null;
    setTime: string | null;
    preRating: number | null;
    status: ArtistStatus;
    isCollaboration: boolean;
    liveRating: number | null;
    liveNotes: string;
    isInMyFestivals: boolean;
  }>;
  friendReviews: FriendArtistReviewDTO[];
}

export async function getArtistDetail(
  userId: string,
  artistId: string,
  db: PrismaClient = getDb(),
): Promise<ArtistDetailResult | null> {
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `user:${userId}:artist:${artistId}:v2`;
  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<ArtistDetailResult>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  // Collapse 9 sequential Prisma relation roundtrips into 1 parallel roundtrip (+1 if user has friends).
  const [artist, state, albumRows, entryRows, friendIds] = await Promise.all([
    db.artist.findUnique({
      where: { id: artistId },
      select: {
        id: true,
        name: true,
        mbid: true,
        country: true,
        bio: true,
        imagePath: true,
        syncStatus: true,
        syncError: true,
      },
    }),
    db.userArtistState.findUnique({
      where: { userId_artistId: { userId, artistId } },
      select: { rating: true, notes: true },
    }),
    db.$queryRaw<ArtistDetailAlbumRow[]>`
      SELECT
        al."id" AS id,
        al."title" AS title,
        al."releaseYear" AS release_year,
        al."releaseType" AS release_type,
        al."coverPath" AS cover_path,
        uas."isPinned" AS is_pinned,
        uas."customUrl" AS custom_url
      FROM "Album" al
      LEFT JOIN "UserAlbumState" uas
        ON uas."albumId" = al."id" AND uas."userId" = ${userId}
      WHERE al."artistId" = ${artistId}
    `,
    db.$queryRaw<ArtistDetailEntryRow[]>`
      SELECT
        e."id" AS entry_id,
        ed."id" AS edition_id,
        ed."slug" AS edition_slug,
        ed."year" AS edition_year,
        f."slug" AS festival_slug,
        f."name" AS festival_name,
        e."billingName" AS billing_name,
        e."subtitle" AS subtitle,
        e."day" AS day,
        e."stage" AS stage,
        e."setTime" AS set_time,
        ues."preRating" AS pre_rating,
        ues."status" AS entry_status,
        ues."liveRating" AS live_rating,
        ues."liveNotes" AS live_notes,
        (
          SELECT COUNT(*) FROM "FestivalEntryArtist" fea_count
          WHERE fea_count."entryId" = e."id"
        ) AS artists_count,
        ufe."editionId" AS in_my_festivals
      FROM "FestivalEntryArtist" fea
      INNER JOIN "FestivalEntry" e ON e."id" = fea."entryId"
      INNER JOIN "FestivalEdition" ed ON ed."id" = e."editionId"
      INNER JOIN "Festival" f ON f."id" = ed."festivalId"
      LEFT JOIN "UserEntryState" ues
        ON ues."entryId" = e."id" AND ues."userId" = ${userId}
      LEFT JOIN "UserFestivalEdition" ufe
        ON ufe."editionId" = ed."id" AND ufe."userId" = ${userId}
      WHERE fea."artistId" = ${artistId}
    `,
    getAcceptedFriendIds(userId, db),
  ]);

  if (!artist) {
    return null;
  }

  const hydratedAlbums = albumRows.map((album) => ({
    id: album.id,
    title: album.title,
    releaseYear: album.release_year !== null ? Number(album.release_year) : null,
    releaseType: album.release_type,
    coverPath: album.cover_path,
    isPinned: Boolean(album.is_pinned),
    customUrl: album.custom_url,
  }));

  const entryMetaById = new Map(
    entryRows.map((row) => [
      row.entry_id,
      { festivalName: row.festival_name, festivalYear: Number(row.edition_year) },
    ]),
  );

  let friendReviews: FriendArtistReviewDTO[] = [];

  if (friendIds.length > 0) {
    const entryIds = entryRows.map((row) => row.entry_id);
    const [friendUsers, friendArtistStates, friendEntryStates] = await Promise.all([
      db.user.findMany({
        where: { id: { in: friendIds }, isActive: true },
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarPath: true,
          festivalsVisibility: true,
          ratingsVisibility: true,
          notesVisibility: true,
        },
      }),
      db.userArtistState.findMany({
        where: {
          artistId: artist.id,
          userId: { in: friendIds },
          rating: { not: null },
        },
        select: { userId: true, rating: true, updatedAt: true },
      }),
      entryIds.length > 0
        ? db.userEntryState.findMany({
            where: {
              entryId: { in: entryIds },
              userId: { in: friendIds },
              liveRating: { not: null },
            },
            orderBy: { updatedAt: "desc" },
            select: { userId: true, entryId: true, liveRating: true, updatedAt: true },
          })
        : Promise.resolve([]),
    ]);

    const stateByFriend = new Map(friendArtistStates.map((s) => [s.userId, s]));
    const liveByFriend = new Map<string, (typeof friendEntryStates)[number]>();
    for (const ls of friendEntryStates) {
      if (!liveByFriend.has(ls.userId)) {
        liveByFriend.set(ls.userId, ls);
      }
    }

    for (const friend of friendUsers) {
      const aState = stateByFriend.get(friend.id);
      const lState = liveByFriend.get(friend.id);
      if (!aState && !lState) continue;

      const canSeeRatings = friend.ratingsVisibility === "FRIENDS";

      const rating = canSeeRatings ? (aState?.rating ?? null) : null;
      // Personal artist notes and live comments are strictly private and never exposed to friends.
      const notes = null;
      const liveRating = canSeeRatings ? (lState?.liveRating ?? null) : null;
      const liveNotes = null;

      if (rating === null && liveRating === null) {
        continue;
      }

      const canSeeFest = friend.festivalsVisibility === "FRIENDS";
      const updatedAtDate =
        aState && lState
          ? new Date(Math.max(aState.updatedAt.getTime(), lState.updatedAt.getTime()))
          : (aState?.updatedAt ?? lState?.updatedAt ?? new Date(0));
      const liveMeta = lState ? entryMetaById.get(lState.entryId) : undefined;

      friendReviews.push({
        userId: friend.id,
        username: friend.username,
        displayName: friend.displayName,
        avatarPath: friend.avatarPath,
        rating,
        notes,
        liveRating,
        liveNotes,
        festivalName: canSeeFest && liveMeta ? liveMeta.festivalName : null,
        festivalYear: canSeeFest && liveMeta ? liveMeta.festivalYear : null,
        updatedAt: updatedAtDate.toISOString(),
      });
    }

    friendReviews = friendReviews.sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
    );
  }

  const detail = {
    id: artist.id,
    name: artist.name,
    mbid: artist.mbid,
    country: artist.country,
    bio: artist.bio,
    imagePath: artist.imagePath,
    rating: state?.rating ?? null,
    notes: state?.notes ?? "",
    syncStatus: artist.syncStatus,
    syncError: artist.syncError,
    albums: sortAlbumsForShelf(hydratedAlbums),
    festivals: entryRows
      .map((row) => {
        const normalized = normalizeLegacyEntryState(
          row.entry_status,
          row.pre_rating !== null ? Number(row.pre_rating) : null,
        );
        return {
          entryId: row.entry_id,
          festivalId: row.edition_id,
          festivalSlug: row.edition_slug,
          festivalBrandSlug: row.festival_slug,
          festivalName: row.festival_name,
          festivalYear: Number(row.edition_year),
          billingName: row.billing_name,
          subtitle: row.subtitle,
          day: row.day,
          stage: row.stage,
          setTime: row.set_time,
          preRating: normalized.preRating,
          status: normalized.status,
          isCollaboration: Number(row.artists_count ?? 0) > 1,
          liveRating: row.live_rating !== null ? Number(row.live_rating) : null,
          liveNotes: row.live_notes ?? "",
          isInMyFestivals: row.in_my_festivals !== null,
        };
      })
      .sort((a, b) => {
        if (a.isInMyFestivals !== b.isInMyFestivals) {
          return a.isInMyFestivals ? -1 : 1;
        }
        return b.festivalYear - a.festivalYear;
      }),
    friendReviews,
  };

  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(cacheKey, detail, {
      ttl: ARTIST_DETAIL_CACHE_TTL_S,
      tags: [CATALOG_CACHE_TAG, userLineupCacheTag(userId), artistCacheTag(artistId)],
      name: "user-artist-detail",
    });
  }

  return detail;
}

export async function searchCatalogArtists(
  userId: string,
  rawQuery = "",
  limit = 40,
  db: PrismaClient = getDb(),
): Promise<GlobalArtistSearchItemDTO[]> {
  const normalizedNeedle = normalizeArtistName(rawQuery);
  const safeLimit = Math.min(Math.max(limit, 1), 100);

  const whereClause = normalizedNeedle
    ? {
        OR: [
          { normalizedName: { contains: normalizedNeedle } },
          {
            entries: {
              some: {
                entry: {
                  edition: {
                    festival: {
                      normalizedName: { contains: normalizedNeedle },
                    },
                  },
                },
              },
            },
          },
        ],
      }
    : undefined;

  const [myMemberships, artists] = await Promise.all([
    db.userFestivalEdition.findMany({
      where: { userId },
      select: { editionId: true },
    }),
    db.artist.findMany({
      ...(whereClause ? { where: whereClause } : {}),
      select: {
        id: true,
        name: true,
        country: true,
        imagePath: true,
        userStates: {
          where: { userId },
          take: 1,
          select: {
            rating: true,
          },
        },
        entries: {
          select: {
            entry: {
              select: {
                id: true,
                artists: { select: { artistId: true } },
                userStates: {
                  where: { userId },
                  take: 1,
                  select: { preRating: true, status: true },
                },
                edition: {
                  select: {
                    id: true,
                    slug: true,
                    year: true,
                    festival: { select: { slug: true, name: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ name: "asc" }],
      take: 200,
    }),
  ]);

  const myEditionIds = new Set(myMemberships.map((m) => m.editionId));

  return artists
    .map((artist) => {
      const state = artist.userStates[0];
      const seenEditions = new Set<string>();
      const festivals: GlobalArtistSearchItemDTO["festivals"] = [];

      for (const link of artist.entries) {
        const ed = link.entry.edition;
        if (seenEditions.has(ed.id)) continue;
        seenEditions.add(ed.id);
        const entryState = link.entry.userStates[0];
        const normalizedState = normalizeLegacyEntryState(
          entryState?.status,
          entryState?.preRating,
        );
        festivals.push({
          editionId: ed.id,
          slug: ed.slug,
          brandSlug: ed.festival.slug,
          name: ed.festival.name,
          year: ed.year,
          isInMyFestivals: myEditionIds.has(ed.id),
          isCollaboration: link.entry.artists.length > 1,
          preRating: normalizedState.preRating,
          status: normalizedState.status,
        });
      }

      festivals.sort((a, b) => {
        if (a.isInMyFestivals !== b.isInMyFestivals) {
          return a.isInMyFestivals ? -1 : 1;
        }
        return b.year - a.year;
      });

      return {
        id: artist.id,
        name: artist.name,
        country: artist.country,
        imagePath: artist.imagePath,
        rating: state?.rating ?? null,
        festivals,
      };
    })
    .sort((a, b) => {
      const aInMine = a.festivals.some((f) => f.isInMyFestivals) ? 1 : 0;
      const bInMine = b.festivals.some((f) => f.isInMyFestivals) ? 1 : 0;
      if (aInMine !== bInMine) {
        return bInMine - aInMine;
      }
      const aRated = a.rating ?? -1;
      const bRated = b.rating ?? -1;
      if (aRated !== bRated) {
        return bRated - aRated;
      }
      return a.name.localeCompare(b.name);
    })
    .slice(0, safeLimit);
}

export async function updateArtistRating(
  userId: string,
  rawInput: UpdateArtistRatingInput,
  db: PrismaClient = getDb(),
) {
  const input = updateArtistRatingSchema.parse(rawInput);
  const [artist, existingState] = await Promise.all([
    db.artist.findUnique({ where: { id: input.artistId }, select: { id: true } }),
    db.userArtistState.findUnique({
      where: { userId_artistId: { userId, artistId: input.artistId } },
      select: { notes: true, ratedAt: true },
    }),
  ]);

  if (!artist) {
    throw new DomainError("Artista no encontrado");
  }

  const nextRatedAt =
    input.rating !== null ? new Date() : existingState?.notes.trim() ? existingState.ratedAt : null;

  const updated = await db.userArtistState.upsert({
    where: { userId_artistId: { userId, artistId: input.artistId } },
    create: {
      userId,
      artistId: input.artistId,
      rating: input.rating,
      ratedAt: nextRatedAt,
    },
    update: {
      rating: input.rating,
      ratedAt: nextRatedAt,
    },
  });

  await invalidateUserLineupCache(userId);
  return { id: input.artistId, rating: updated.rating };
}

export async function updateArtistNotes(
  userId: string,
  rawInput: UpdateArtistNotesInput,
  db: PrismaClient = getDb(),
) {
  const input = updateArtistNotesSchema.parse(rawInput);
  const [artist, existingState] = await Promise.all([
    db.artist.findUnique({
      where: { id: input.artistId },
      select: { id: true },
    }),
    db.userArtistState.findUnique({
      where: { userId_artistId: { userId, artistId: input.artistId } },
      select: { rating: true, ratedAt: true },
    }),
  ]);
  if (!artist) {
    throw new DomainError("Artista no encontrado");
  }

  const hasText = input.notes.trim().length > 0;
  const nextRatedAt = hasText
    ? new Date()
    : existingState?.rating !== null && existingState?.rating !== undefined
      ? existingState.ratedAt
      : null;

  const updated = await db.userArtistState.upsert({
    where: { userId_artistId: { userId, artistId: input.artistId } },
    create: {
      userId,
      artistId: input.artistId,
      notes: input.notes,
      ratedAt: nextRatedAt,
    },
    update: {
      notes: input.notes,
      ratedAt: nextRatedAt,
    },
  });

  await invalidateUserLineupCache(userId);
  return { id: input.artistId, notes: updated.notes };
}

export async function updateAlbumPin(
  userId: string,
  rawInput: UpdateAlbumPinInput,
  db: PrismaClient = getDb(),
) {
  const input = updateAlbumPinSchema.parse(rawInput);
  const album = await db.album.findUnique({
    where: { id: input.albumId },
    select: { id: true, mbid: true },
  });
  if (!album) {
    throw new DomainError("Álbum no encontrado");
  }

  const targetIds = album.mbid
    ? (
        await db.album.findMany({
          where: { mbid: album.mbid },
          select: { id: true },
        })
      ).map((row) => row.id)
    : [album.id];

  await db.$transaction(
    targetIds.map((albumId) =>
      db.userAlbumState.upsert({
        where: { userId_albumId: { userId, albumId } },
        create: {
          userId,
          albumId,
          isPinned: input.isPinned,
        },
        update: { isPinned: input.isPinned },
      }),
    ),
  );

  await invalidateUserLineupCache(userId);
  return { id: input.albumId, isPinned: input.isPinned };
}

export async function updateAlbumCustomUrl(
  userId: string,
  rawInput: UpdateAlbumCustomUrlInput,
  db: PrismaClient = getDb(),
) {
  const input = updateAlbumCustomUrlSchema.parse(rawInput);
  const album = await db.album.findUnique({
    where: { id: input.albumId },
    select: { id: true, mbid: true },
  });
  if (!album) {
    throw new DomainError("Álbum no encontrado");
  }

  const cleaned = input.customUrl && input.customUrl.length > 0 ? input.customUrl : null;
  const targetIds = album.mbid
    ? (
        await db.album.findMany({
          where: { mbid: album.mbid },
          select: { id: true },
        })
      ).map((row) => row.id)
    : [album.id];

  await db.$transaction(
    targetIds.map((albumId) =>
      db.userAlbumState.upsert({
        where: { userId_albumId: { userId, albumId } },
        create: {
          userId,
          albumId,
          customUrl: cleaned,
        },
        update: { customUrl: cleaned },
      }),
    ),
  );

  await invalidateUserLineupCache(userId);
  return { id: input.albumId, customUrl: cleaned };
}

/**
 * Updates MusicBrainz MBID & country while preserving every user's rating, status, notes,
 * and festival links. Clears albums from the wrong artist unless any user pinned or customized them.
 */
export async function disambiguateArtist(
  rawInput: DisambiguateArtistInput,
  options: { db?: PrismaClient; queue?: SyncQueue; enqueueSync?: boolean; mediaDir?: string } = {},
) {
  const input = disambiguateArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const shouldEnqueue = options.enqueueSync ?? true;

  const { updated, staleMediaPaths } = await db.$transaction(async (tx) => {
    const existing = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: { id: true, imagePath: true },
    });
    if (!existing) {
      throw new DomainError("Artista no encontrado");
    }

    const conflict = await tx.artist.findUnique({
      where: { mbid: input.mbid },
      select: { id: true, name: true },
    });
    if (conflict && conflict.id !== input.artistId) {
      throw new DomainError(
        `Este artista de MusicBrainz ya está vinculado a la ficha de «${conflict.name}».`,
      );
    }

    const albumsToDelete = await tx.album.findMany({
      where: {
        artistId: input.artistId,
        userStates: {
          none: {
            OR: [{ isPinned: true }, { customUrl: { not: null } }],
          },
        },
      },
      select: { id: true, coverPath: true },
    });

    if (albumsToDelete.length > 0) {
      await tx.album.deleteMany({
        where: { id: { in: albumsToDelete.map((album) => album.id) } },
      });
    }

    const artist = await tx.artist.update({
      where: { id: input.artistId },
      data: {
        mbid: input.mbid,
        country: input.country ?? null,
        bio: null,
        imagePath: null,
        imageLocked: false,
        photoFailures: 0,
        photoNextAttemptAt: null,
        deezerId: null,
        syncStatus: "PENDING",
        syncError: null,
        syncedAt: null,
      },
    });

    const paths = [existing.imagePath, ...albumsToDelete.map((album) => album.coverPath)].filter(
      (p): p is string => Boolean(p),
    );

    return { updated: artist, staleMediaPaths: paths };
  });

  if (staleMediaPaths.length > 0) {
    await Promise.all(staleMediaPaths.map((p) => deleteMediaFile(p, options.mediaDir)));
  }

  if (shouldEnqueue) {
    const queue = options.queue ?? getSyncQueue();
    queue.enqueue(updated.id, { rerunIfActive: true });
  }

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return updated;
}

interface ArtistPhotoServiceOptions {
  db?: PrismaClient;
  queue?: SyncQueue;
  enqueueSync?: boolean;
  mediaDir?: string;
}

/**
 * Stores an admin-uploaded photo and locks it: automatic searches never replace it again
 * (only `forceArtistPhotoSearch` or `removeArtistPhoto` unlock the artist).
 */
export async function uploadArtistPhoto(
  artistId: string,
  buffer: Buffer,
  options: ArtistPhotoServiceOptions = {},
): Promise<{ imagePath: string }> {
  const db = options.db ?? getDb();
  const existing = await db.artist.findUnique({
    where: { id: artistId },
    select: { id: true, imagePath: true },
  });
  if (!existing) {
    throw new DomainError("Artista no encontrado");
  }

  const imagePath = await processAndSaveArtistPhoto({
    buffer,
    artistId,
    previousPath: existing.imagePath,
    mediaDir: options.mediaDir,
  });

  await db.artist.update({
    where: { id: artistId },
    data: { imagePath, imageLocked: true, photoFailures: 0, photoNextAttemptAt: null },
  });
  await invalidateCatalogCache([artistCacheTag(artistId)]);
  return { imagePath };
}

/** Removes the current photo, unlocks the artist and searches a new photo automatically. */
export async function removeArtistPhoto(
  artistId: string,
  options: ArtistPhotoServiceOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const existing = await db.artist.findUnique({
    where: { id: artistId },
    select: { id: true, imagePath: true },
  });
  if (!existing) {
    throw new DomainError("Artista no encontrado");
  }

  await db.artist.update({
    where: { id: artistId },
    data: {
      imagePath: null,
      imageLocked: false,
      photoFailures: 0,
      photoNextAttemptAt: null,
      syncStatus: "PENDING",
      syncError: null,
    },
  });
  await deleteMediaFile(existing.imagePath, options.mediaDir);

  if (options.enqueueSync ?? true) {
    (options.queue ?? getSyncQueue()).enqueue(artistId, { rerunIfActive: true });
  }
  await invalidateCatalogCache([artistCacheTag(artistId)]);
}

/**
 * Admin-forced photo search: ignores the admin lock, the retry schedule and any existing photo
 * (an existing photo is only replaced if a new one is actually found).
 */
export async function forceArtistPhotoSearch(
  artistId: string,
  options: ArtistPhotoServiceOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const existing = await db.artist.findUnique({ where: { id: artistId }, select: { id: true } });
  if (!existing) {
    throw new DomainError("Artista no encontrado");
  }

  await db.artist.update({
    where: { id: artistId },
    data: {
      imageLocked: false,
      photoFailures: 0,
      photoNextAttemptAt: null,
      syncStatus: "PENDING",
      syncError: null,
    },
  });

  if (options.enqueueSync ?? true) {
    (options.queue ?? getSyncQueue()).enqueue(artistId, {
      rerunIfActive: true,
      forcePhoto: true,
    });
  }
  await invalidateCatalogCache([artistCacheTag(artistId)]);
}
