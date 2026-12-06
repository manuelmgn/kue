import type {
  AdminArtistFestivalAppearanceDTO,
  AdminArtistListDTO,
  AdminArtistRowDTO,
  FriendArtistReviewDTO,
  GlobalArtistSearchItemDTO,
} from "@/components/features/types";
import { normalizeArtistName } from "@/domain/artist-matching";
import { DomainError } from "@/domain/errors";
import { normalizeLegacyEntryState, sortAlbumsForShelf } from "@/domain/rating";
import {
  type AdminAddArtistAliasInput,
  type AdminCreateArtistInput,
  type AdminDeleteArtistInput,
  type AdminListArtistsInput,
  type AdminMergeArtistsInput,
  type AdminRemoveArtistAliasInput,
  type AdminResyncArtistInput,
  type AdminUpdateArtistInput,
  type ArtistStatus,
  adminAddArtistAliasSchema,
  adminCreateArtistSchema,
  adminDeleteArtistSchema,
  adminListArtistsSchema,
  adminMergeArtistsSchema,
  adminRemoveArtistAliasSchema,
  adminResyncArtistSchema,
  adminUpdateArtistSchema,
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
  Prisma,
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
import { syncArtist } from "@/server/sync/sync-artist";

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
  aliases: string[];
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
        aliases: {
          select: { name: true },
          orderBy: { name: "asc" },
        },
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
    aliases: artist.aliases.map((alias) => alias.name),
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
          { aliases: { some: { normalizedName: { contains: normalizedNeedle } } } },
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
        aliases: {
          select: { name: true },
          orderBy: { name: "asc" },
        },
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
        aliases: artist.aliases.map((alias) => alias.name),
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
  options: {
    db?: PrismaClient;
    queue?: SyncQueue;
    enqueueSync?: boolean;
    syncImmediately?: boolean;
    mediaDir?: string;
  } = {},
) {
  const input = disambiguateArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const shouldEnqueue = options.enqueueSync ?? true;
  const shouldSyncImmediately =
    (options.syncImmediately ?? false) && process.env.KUE_SYNC_DISABLED !== "1";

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

  let finalArtist = updated;

  if (shouldSyncImmediately) {
    try {
      await syncArtist(updated.id, {
        db,
        ...(options.mediaDir ? { mediaDir: options.mediaDir } : {}),
        forcePhoto: true,
        preferMbidMedia: true,
      });
      const refreshed = await db.artist.findUnique({ where: { id: updated.id } });
      if (refreshed) {
        finalArtist = refreshed;
      }
    } catch {
      if (shouldEnqueue) {
        const queue = options.queue ?? getSyncQueue();
        queue.enqueue(updated.id, { rerunIfActive: true, forcePhoto: true });
      }
    }
  } else if (shouldEnqueue) {
    const queue = options.queue ?? getSyncQueue();
    queue.enqueue(updated.id, { rerunIfActive: true, forcePhoto: true });
  }

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return finalArtist;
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

const adminArtistSelect = {
  id: true,
  name: true,
  mbid: true,
  country: true,
  imagePath: true,
  imageLocked: true,
  syncStatus: true,
  syncError: true,
  createdAt: true,
  aliases: {
    select: { id: true, name: true },
    orderBy: { name: "asc" as const },
  },
  _count: {
    select: {
      albums: true,
      userStates: true,
    },
  },
  entries: {
    select: {
      entry: {
        select: {
          edition: {
            select: {
              id: true,
              slug: true,
              year: true,
              festival: {
                select: { slug: true, name: true },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ArtistSelect;

type AdminArtistSelected = Prisma.ArtistGetPayload<{ select: typeof adminArtistSelect }>;

function mapAdminArtistRow(artist: AdminArtistSelected): AdminArtistRowDTO {
  const seenEditions = new Set<string>();
  const festivals: AdminArtistFestivalAppearanceDTO[] = [];

  for (const link of artist.entries) {
    const ed = link.entry.edition;
    if (seenEditions.has(ed.id)) continue;
    seenEditions.add(ed.id);
    festivals.push({
      editionId: ed.id,
      festivalName: ed.festival.name,
      festivalBrandSlug: ed.festival.slug,
      editionSlug: ed.slug,
      year: ed.year,
    });
  }

  festivals.sort((a, b) => b.year - a.year || a.festivalName.localeCompare(b.festivalName));

  return {
    id: artist.id,
    name: artist.name,
    aliases: artist.aliases,
    mbid: artist.mbid,
    country: artist.country,
    imagePath: artist.imagePath,
    imageLocked: artist.imageLocked,
    syncStatus: artist.syncStatus,
    syncError: artist.syncError,
    albumsCount: artist._count.albums,
    ratingsCount: artist._count.userStates,
    festivals,
    createdAt: artist.createdAt.toISOString(),
  };
}

export async function getAdminArtistRow(
  artistId: string,
  db: PrismaClient = getDb(),
): Promise<AdminArtistRowDTO | null> {
  const artist = await db.artist.findUnique({
    where: { id: artistId },
    select: adminArtistSelect,
  });
  return artist ? mapAdminArtistRow(artist) : null;
}

export async function listAdminArtists(
  rawInput: AdminListArtistsInput = {},
  db: PrismaClient = getDb(),
): Promise<AdminArtistListDTO> {
  const input = adminListArtistsSchema.parse(rawInput);
  const rawQuery = input.query?.trim() ?? "";
  const normalizedNeedle = normalizeArtistName(rawQuery);

  const conditions: Prisma.ArtistWhereInput[] = [];

  if (rawQuery) {
    const orClauses: Prisma.ArtistWhereInput[] = [
      { mbid: { contains: rawQuery.toLowerCase() } },
      { country: { contains: rawQuery.toUpperCase() } },
    ];
    if (normalizedNeedle) {
      orClauses.push(
        { normalizedName: { contains: normalizedNeedle } },
        { aliases: { some: { normalizedName: { contains: normalizedNeedle } } } },
        {
          entries: {
            some: {
              entry: {
                edition: {
                  festival: { normalizedName: { contains: normalizedNeedle } },
                },
              },
            },
          },
        },
      );
    }
    conditions.push({ OR: orClauses });
  }

  switch (input.filter) {
    case "UNASSIGNED":
      conditions.push({ entries: { none: {} } });
      break;
    case "NO_PHOTO":
      conditions.push({ imagePath: null });
      break;
    case "UNIDENTIFIED":
      conditions.push({ OR: [{ mbid: null }, { syncStatus: "FAILED" }] });
      break;
    case "WITH_ALIASES":
      conditions.push({ aliases: { some: {} } });
      break;
    case "ALL":
      break;
  }

  const where: Prisma.ArtistWhereInput = conditions.length > 0 ? { AND: conditions } : {};
  const skip = (input.page - 1) * input.pageSize;

  const [total, rows] = await Promise.all([
    db.artist.count({ where }),
    db.artist.findMany({
      where,
      select: adminArtistSelect,
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      skip,
      take: input.pageSize,
    }),
  ]);

  return {
    items: rows.map(mapAdminArtistRow),
    total,
    page: input.page,
    pageSize: input.pageSize,
  };
}

async function assertArtistNamesAvailable(
  tx: Prisma.TransactionClient,
  normalizedNames: string[],
  excludeArtistId?: string,
): Promise<void> {
  if (normalizedNames.length === 0) return;

  const [primaryConflicts, aliasConflicts] = await Promise.all([
    tx.artist.findMany({
      where: {
        normalizedName: { in: normalizedNames },
        ...(excludeArtistId ? { id: { not: excludeArtistId } } : {}),
      },
      select: { id: true, name: true },
    }),
    tx.artistAlias.findMany({
      where: {
        normalizedName: { in: normalizedNames },
        ...(excludeArtistId ? { artistId: { not: excludeArtistId } } : {}),
      },
      select: {
        name: true,
        artist: { select: { id: true, name: true } },
      },
    }),
  ]);

  const primary = primaryConflicts[0];
  if (primary) {
    throw new DomainError(
      `Ya existe un artista con ese nombre («${primary.name}»). Puedes fusionarlos desde el panel.`,
    );
  }
  const alias = aliasConflicts[0];
  if (alias) {
    throw new DomainError(
      `El nombre «${alias.name}» ya está registrado como nombre alternativo de «${alias.artist.name}».`,
    );
  }
}

export async function adminCreateArtist(
  rawInput: AdminCreateArtistInput,
  options: ArtistPhotoServiceOptions = {},
): Promise<AdminArtistRowDTO> {
  const input = adminCreateArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const normalizedName = normalizeArtistName(input.name);
  if (!normalizedName) {
    throw new DomainError("El nombre del artista no es válido");
  }

  const uniqueAliases: Array<{ name: string; normalizedName: string }> = [];
  const seenNormalized = new Set<string>([normalizedName]);
  for (const rawAlias of input.aliases ?? []) {
    const clean = rawAlias.trim();
    const norm = normalizeArtistName(clean);
    if (!norm || seenNormalized.has(norm)) continue;
    seenNormalized.add(norm);
    uniqueAliases.push({ name: clean, normalizedName: norm });
  }

  const created = await db.$transaction(async (tx) => {
    await assertArtistNamesAvailable(tx, Array.from(seenNormalized));

    if (input.mbid) {
      const mbidConflict = await tx.artist.findUnique({
        where: { mbid: input.mbid },
        select: { name: true },
      });
      if (mbidConflict) {
        throw new DomainError(
          `Este artista de MusicBrainz ya está vinculado a la ficha de «${mbidConflict.name}».`,
        );
      }
    }

    const artist = await tx.artist.create({
      data: {
        name: input.name,
        normalizedName,
        country: input.country && input.country.length > 0 ? input.country.toUpperCase() : null,
        mbid: input.mbid ?? null,
        syncStatus: "PENDING",
        ...(uniqueAliases.length > 0
          ? {
              aliases: {
                create: uniqueAliases,
              },
            }
          : {}),
      },
      select: adminArtistSelect,
    });

    return artist;
  });

  if (options.enqueueSync ?? true) {
    (options.queue ?? getSyncQueue()).enqueue(created.id);
  }

  await invalidateCatalogCache([artistCacheTag(created.id)]);
  return mapAdminArtistRow(created);
}

export async function adminUpdateArtist(
  rawInput: AdminUpdateArtistInput,
  options: { db?: PrismaClient } = {},
): Promise<AdminArtistRowDTO> {
  const input = adminUpdateArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const nextNormalized = normalizeArtistName(input.name);
  if (!nextNormalized) {
    throw new DomainError("El nombre del artista no es válido");
  }

  const updated = await db.$transaction(async (tx) => {
    const existing = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: { id: true, name: true, normalizedName: true },
    });
    if (!existing) {
      throw new DomainError("Artista no encontrado");
    }

    const nameChanged = nextNormalized !== existing.normalizedName;
    if (nameChanged) {
      await assertArtistNamesAvailable(tx, [nextNormalized], existing.id);
      // If the new primary name was already an alias of this same artist, promote it by deleting the alias row.
      await tx.artistAlias.deleteMany({
        where: { artistId: existing.id, normalizedName: nextNormalized },
      });
    }

    if (nameChanged && input.keepOldNameAsAlias) {
      await tx.artistAlias.upsert({
        where: { normalizedName: existing.normalizedName },
        create: {
          artistId: existing.id,
          name: existing.name,
          normalizedName: existing.normalizedName,
        },
        update: {
          artistId: existing.id,
          name: existing.name,
        },
      });
    }

    return tx.artist.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        normalizedName: nextNormalized,
        ...(input.country !== undefined
          ? {
              country:
                input.country && input.country.length > 0 ? input.country.toUpperCase() : null,
            }
          : {}),
      },
      select: adminArtistSelect,
    });
  });

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return mapAdminArtistRow(updated);
}

export async function adminAddArtistAlias(
  rawInput: AdminAddArtistAliasInput,
  options: { db?: PrismaClient } = {},
): Promise<AdminArtistRowDTO> {
  const input = adminAddArtistAliasSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const normalizedAlias = normalizeArtistName(input.name);
  if (!normalizedAlias) {
    throw new DomainError("El nombre alternativo no es válido");
  }

  const updated = await db.$transaction(async (tx) => {
    const artist = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: { id: true, normalizedName: true },
    });
    if (!artist) {
      throw new DomainError("Artista no encontrado");
    }
    if (artist.normalizedName === normalizedAlias) {
      throw new DomainError("Ese nombre ya es el nombre principal del artista");
    }

    const existingOwnAlias = await tx.artistAlias.findUnique({
      where: { normalizedName: normalizedAlias },
      select: { artistId: true },
    });
    if (existingOwnAlias && existingOwnAlias.artistId === artist.id) {
      throw new DomainError("Este artista ya tiene ese nombre alternativo");
    }

    await assertArtistNamesAvailable(tx, [normalizedAlias], artist.id);

    await tx.artistAlias.create({
      data: {
        artistId: artist.id,
        name: input.name,
        normalizedName: normalizedAlias,
      },
    });

    const refreshed = await tx.artist.findUnique({
      where: { id: artist.id },
      select: adminArtistSelect,
    });
    if (!refreshed) {
      throw new DomainError("Artista no encontrado");
    }
    return refreshed;
  });

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return mapAdminArtistRow(updated);
}

export async function adminRemoveArtistAlias(
  rawInput: AdminRemoveArtistAliasInput,
  options: { db?: PrismaClient } = {},
): Promise<AdminArtistRowDTO> {
  const input = adminRemoveArtistAliasSchema.parse(rawInput);
  const db = options.db ?? getDb();

  const updated = await db.$transaction(async (tx) => {
    const alias = await tx.artistAlias.findUnique({
      where: { id: input.aliasId },
      select: { id: true, artistId: true },
    });
    if (!alias || alias.artistId !== input.artistId) {
      throw new DomainError("Nombre alternativo no encontrado");
    }

    await tx.artistAlias.delete({ where: { id: alias.id } });

    const refreshed = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: adminArtistSelect,
    });
    if (!refreshed) {
      throw new DomainError("Artista no encontrado");
    }
    return refreshed;
  });

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return mapAdminArtistRow(updated);
}

/**
 * Merges `sourceArtistId` into `targetArtistId`:
 * - Moves all festival entry links, user ratings/notes, and aliases to target.
 * - Preserves `source.name` as an alias of target (so future imports match target).
 * - Inherits source's photo or MBID if target doesn't have one.
 * - Deletes source artist and cleans up any unreferenced media files.
 */
export async function adminMergeArtists(
  rawInput: AdminMergeArtistsInput,
  options: ArtistPhotoServiceOptions = {},
): Promise<AdminArtistRowDTO> {
  const input = adminMergeArtistsSchema.parse(rawInput);
  if (input.sourceArtistId === input.targetArtistId) {
    throw new DomainError("No puedes fusionar un artista consigo mismo");
  }
  const db = options.db ?? getDb();

  const { merged, staleMediaPaths, shouldResync } = await db.$transaction(async (tx) => {
    const [source, target] = await Promise.all([
      tx.artist.findUnique({
        where: { id: input.sourceArtistId },
        include: {
          aliases: true,
          entries: true,
          userStates: true,
          albums: { select: { id: true, coverPath: true } },
        },
      }),
      tx.artist.findUnique({
        where: { id: input.targetArtistId },
        include: {
          aliases: true,
          entries: true,
          userStates: true,
        },
      }),
    ]);

    if (!source || !target) {
      throw new DomainError("Uno de los artistas no existe");
    }

    // 1. Move festival entry links without duplicating [entryId, artistId]
    const targetEntryIds = new Set(target.entries.map((e) => e.entryId));
    for (const link of source.entries) {
      if (targetEntryIds.has(link.entryId)) {
        await tx.festivalEntryArtist.delete({
          where: { entryId_artistId: { entryId: link.entryId, artistId: source.id } },
        });
      } else {
        await tx.festivalEntryArtist.update({
          where: { entryId_artistId: { entryId: link.entryId, artistId: source.id } },
          data: { artistId: target.id },
        });
      }
    }

    // 2. Merge per-user artist ratings & notes
    const targetStateByUser = new Map(target.userStates.map((s) => [s.userId, s]));
    for (const srcState of source.userStates) {
      const dstState = targetStateByUser.get(srcState.userId);
      if (!dstState) {
        await tx.userArtistState.update({
          where: { userId_artistId: { userId: srcState.userId, artistId: source.id } },
          data: { artistId: target.id },
        });
      } else {
        const nextRating = dstState.rating ?? srcState.rating;
        const dstNotes = dstState.notes.trim();
        const srcNotes = srcState.notes.trim();
        const nextNotes =
          dstNotes && srcNotes && dstNotes !== srcNotes
            ? `${dstNotes}\n\n${srcNotes}`
            : dstNotes || srcNotes;
        const nextRatedAt = dstState.ratedAt ?? srcState.ratedAt;

        await tx.userArtistState.update({
          where: { userId_artistId: { userId: srcState.userId, artistId: target.id } },
          data: {
            rating: nextRating,
            notes: nextNotes,
            ratedAt: nextRatedAt,
          },
        });
        await tx.userArtistState.delete({
          where: { userId_artistId: { userId: srcState.userId, artistId: source.id } },
        });
      }
    }

    // 3. Move aliases and preserve source primary name as an alias of target
    const targetAliasNorms = new Set<string>([
      target.normalizedName,
      ...target.aliases.map((a) => a.normalizedName),
    ]);
    for (const alias of source.aliases) {
      if (targetAliasNorms.has(alias.normalizedName)) {
        await tx.artistAlias.delete({ where: { id: alias.id } });
      } else {
        await tx.artistAlias.update({
          where: { id: alias.id },
          data: { artistId: target.id },
        });
        targetAliasNorms.add(alias.normalizedName);
      }
    }

    const inheritPhoto = !target.imagePath && Boolean(source.imagePath);
    const inheritMbid = !target.mbid && Boolean(source.mbid);
    const stalePaths: string[] = [];

    if (source.imagePath && !inheritPhoto) {
      stalePaths.push(source.imagePath);
    }
    for (const album of source.albums) {
      if (album.coverPath) {
        stalePaths.push(album.coverPath);
      }
    }

    // Clear unique fields on source before deleting/transferring to target
    if (inheritMbid) {
      await tx.artist.update({
        where: { id: source.id },
        data: { mbid: null },
      });
    }

    await tx.artist.delete({ where: { id: source.id } });

    if (!targetAliasNorms.has(source.normalizedName)) {
      await tx.artistAlias.create({
        data: {
          artistId: target.id,
          name: source.name,
          normalizedName: source.normalizedName,
        },
      });
    }

    const patch: Prisma.ArtistUpdateInput = {};
    if (inheritPhoto) {
      patch.imagePath = source.imagePath;
      patch.imageLocked = source.imageLocked;
    }
    if (inheritMbid) {
      patch.mbid = source.mbid;
      patch.syncStatus = "PENDING";
      patch.syncError = null;
      if (!target.country && source.country) {
        patch.country = source.country;
      }
    }
    if (!target.bio && source.bio) {
      patch.bio = source.bio;
    }

    const updatedTarget =
      Object.keys(patch).length > 0
        ? await tx.artist.update({
            where: { id: target.id },
            data: patch,
            select: adminArtistSelect,
          })
        : await tx.artist.findUniqueOrThrow({
            where: { id: target.id },
            select: adminArtistSelect,
          });

    return { merged: updatedTarget, staleMediaPaths: stalePaths, shouldResync: inheritMbid };
  });

  if (staleMediaPaths.length > 0) {
    await Promise.all(staleMediaPaths.map((p) => deleteMediaFile(p, options.mediaDir)));
  }

  if (shouldResync && (options.enqueueSync ?? true)) {
    (options.queue ?? getSyncQueue()).enqueue(merged.id, { rerunIfActive: true });
  }

  await invalidateCatalogCache([
    artistCacheTag(input.sourceArtistId),
    artistCacheTag(input.targetArtistId),
  ]);
  return mapAdminArtistRow(merged);
}

/**
 * Re-queues an artist for automatic sync, optionally clearing a wrong MBID first.
 */
export async function adminResyncArtist(
  rawInput: AdminResyncArtistInput,
  options: ArtistPhotoServiceOptions = {},
): Promise<AdminArtistRowDTO> {
  const input = adminResyncArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();

  const { updated, staleMediaPaths } = await db.$transaction(async (tx) => {
    const existing = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: { id: true, imagePath: true, imageLocked: true },
    });
    if (!existing) {
      throw new DomainError("Artista no encontrado");
    }

    const stalePaths: string[] = [];
    if (input.clearIdentity) {
      const albumsToDelete = await tx.album.findMany({
        where: {
          artistId: existing.id,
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
          where: { id: { in: albumsToDelete.map((a) => a.id) } },
        });
        for (const a of albumsToDelete) {
          if (a.coverPath) stalePaths.push(a.coverPath);
        }
      }
      if (existing.imagePath && !existing.imageLocked) {
        stalePaths.push(existing.imagePath);
      }
    }

    const artist = await tx.artist.update({
      where: { id: existing.id },
      data: input.clearIdentity
        ? {
            mbid: null,
            country: null,
            bio: null,
            deezerId: null,
            ...(existing.imageLocked ? {} : { imagePath: null }),
            photoFailures: 0,
            photoNextAttemptAt: null,
            syncStatus: "PENDING",
            syncError: null,
            syncedAt: null,
          }
        : {
            syncStatus: "PENDING",
            syncError: null,
          },
      select: adminArtistSelect,
    });

    return { updated: artist, staleMediaPaths: stalePaths };
  });

  if (staleMediaPaths.length > 0) {
    await Promise.all(staleMediaPaths.map((p) => deleteMediaFile(p, options.mediaDir)));
  }

  if (options.enqueueSync ?? true) {
    (options.queue ?? getSyncQueue()).enqueue(updated.id, { rerunIfActive: true });
  }

  await invalidateCatalogCache([artistCacheTag(updated.id)]);
  return mapAdminArtistRow(updated);
}

/**
 * Deletes an artist only if it is not linked to any festival entry.
 */
export async function adminDeleteArtist(
  rawInput: AdminDeleteArtistInput,
  options: { db?: PrismaClient; mediaDir?: string } = {},
): Promise<{ deleted: true }> {
  const input = adminDeleteArtistSchema.parse(rawInput);
  const db = options.db ?? getDb();

  const staleMediaPaths = await db.$transaction(async (tx) => {
    const artist = await tx.artist.findUnique({
      where: { id: input.artistId },
      select: {
        id: true,
        imagePath: true,
        albums: { select: { coverPath: true } },
        _count: { select: { entries: true } },
      },
    });
    if (!artist) {
      throw new DomainError("Artista no encontrado");
    }
    if (artist._count.entries > 0) {
      throw new DomainError(
        "No se puede eliminar un artista asociado a festivales; fusiónalo con otro o quítalo primero del cartel.",
      );
    }

    await tx.artist.delete({ where: { id: artist.id } });

    return [artist.imagePath, ...artist.albums.map((a) => a.coverPath)].filter((p): p is string =>
      Boolean(p),
    );
  });

  if (staleMediaPaths.length > 0) {
    await Promise.all(staleMediaPaths.map((p) => deleteMediaFile(p, options.mediaDir)));
  }

  await invalidateCatalogCache([artistCacheTag(input.artistId)]);
  return { deleted: true };
}
