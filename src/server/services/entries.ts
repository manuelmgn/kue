import { randomUUID } from "node:crypto";
import { normalizeArtistName } from "@/domain/artist-matching";
import {
  areSlotListsEqual,
  type EntryScheduleSlot,
  parseEntrySlots,
  serializeEntrySlots,
} from "@/domain/entry-slots";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { isEditionPast } from "@/domain/festival-dates";
import {
  type EntryFilterCriteria,
  matchesEntryFilters,
  normalizeLegacyEntryState,
  partitionEntryDiscography,
  resolveStatusOnRating,
} from "@/domain/rating";
import {
  type ArtistStatus,
  type DeleteEntryInput,
  deleteEntrySchema,
  type UpdateEntryArtistsInput,
  type UpdateEntryPreNotesInput,
  type UpdateEntryPreRatingInput,
  type UpdateEntryScheduleInput,
  type UpdateEntryStatusInput,
  updateEntryArtistsSchema,
  updateEntryPreNotesSchema,
  updateEntryPreRatingSchema,
  updateEntryScheduleSchema,
  updateEntryStatusSchema,
} from "@/domain/schemas";
import type {
  ArtistStatus as PrismaArtistStatus,
  PrismaClient,
  SyncStatus,
} from "@/generated/prisma/client";
import {
  CATALOG_CACHE_TAG,
  invalidateCatalogCache,
  invalidateUserLineupCache,
  isRuntimeCacheEnabled,
  runtimeCacheGet,
  scheduleRuntimeCacheSet,
  userLineupCacheTag,
} from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { getAcceptedFriendIds } from "@/server/services/friends";
import { getSyncQueue, type SyncQueue } from "@/server/sync/queue";

const LINEUP_RUNTIME_CACHE_TTL_S = 120;

interface FlatLineupRow {
  entry_id: string;
  edition_id: string;
  billing_name: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  set_time: string | null;
  slots: string | null;
  entry_status: PrismaArtistStatus | null;
  pre_rating: number | null;
  pre_notes: string | null;
  live_rating: number | null;
  live_notes: string | null;
  artist_position: number | null;
  artist_id: string | null;
  artist_name: string | null;
  artist_country: string | null;
  artist_image_path: string | null;
  artist_sync_status: SyncStatus | null;
  artist_rating: number | null;
  artist_notes: string | null;
}

export async function listFestivalEntries(
  userId: string,
  editionId: string,
  filters: EntryFilterCriteria = {},
  db: PrismaClient = getDb(),
) {
  type HydratedEntry = {
    id: string;
    editionId: string;
    billingName: string;
    subtitle: string | null;
    day: string | null;
    stage: string | null;
    setTime: string | null;
    slots: EntryScheduleSlot[];
    status: ArtistStatus;
    preRating: number | null;
    preNotes: string;
    liveRating: number | null;
    liveNotes: string;
    artists: Array<{
      position: number;
      artist: {
        id: string;
        name: string;
        country: string | null;
        imagePath: string | null;
        rating: number | null;
        notes: string;
        syncStatus: SyncStatus;
      };
    }>;
  };

  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `user:${userId}:lineup:${editionId}:v3`;
  let hydrated: HydratedEntry[] | null = canUseRuntimeCache
    ? await runtimeCacheGet<HydratedEntry[]>(cacheKey)
    : null;

  if (!hydrated) {
    // Single ANSI SQL JOIN works identically on PostgreSQL and SQLite, collapsing
    // Prisma's 4 sequential relation roundtrips into 1 network roundtrip.
    const rows = await db.$queryRaw<FlatLineupRow[]>`
      SELECT
        e."id" AS entry_id,
        e."editionId" AS edition_id,
        e."billingName" AS billing_name,
        e."subtitle" AS subtitle,
        e."day" AS day,
        e."stage" AS stage,
        e."setTime" AS set_time,
        e."slots" AS slots,
        ues."status" AS entry_status,
        ues."preRating" AS pre_rating,
        ues."preNotes" AS pre_notes,
        ues."liveRating" AS live_rating,
        ues."liveNotes" AS live_notes,
        fea."position" AS artist_position,
        a."id" AS artist_id,
        a."name" AS artist_name,
        a."country" AS artist_country,
        a."imagePath" AS artist_image_path,
        a."syncStatus" AS artist_sync_status,
        uas."rating" AS artist_rating,
        uas."notes" AS artist_notes
      FROM "FestivalEntry" e
      LEFT JOIN "UserEntryState" ues
        ON ues."entryId" = e."id" AND ues."userId" = ${userId}
      LEFT JOIN "FestivalEntryArtist" fea
        ON fea."entryId" = e."id"
      LEFT JOIN "Artist" a
        ON a."id" = fea."artistId"
      LEFT JOIN "UserArtistState" uas
        ON uas."artistId" = a."id" AND uas."userId" = ${userId}
      WHERE e."editionId" = ${editionId}
      ORDER BY e."sortOrder" ASC, e."billingName" ASC, fea."position" ASC
    `;

    const entryMap = new Map<string, HydratedEntry>();
    for (const row of rows) {
      let entry = entryMap.get(row.entry_id);
      if (!entry) {
        const normalizedState = normalizeLegacyEntryState(
          row.entry_status,
          row.pre_rating !== null ? Number(row.pre_rating) : null,
        );
        const slots = parseEntrySlots(row.slots, {
          day: row.day,
          stage: row.stage,
          setTime: row.set_time,
        });
        entry = {
          id: row.entry_id,
          editionId: row.edition_id,
          billingName: row.billing_name,
          subtitle: row.subtitle,
          day: slots[0]?.day ?? row.day,
          stage: slots[0]?.stage ?? row.stage,
          setTime: slots[0]?.setTime ?? row.set_time,
          slots,
          status: normalizedState.status,
          preRating: normalizedState.preRating,
          preNotes: row.pre_notes ?? "",
          liveRating: row.live_rating !== null ? Number(row.live_rating) : null,
          liveNotes: row.live_notes ?? "",
          artists: [],
        };
        entryMap.set(row.entry_id, entry);
      }

      if (row.artist_id && row.artist_name && row.artist_sync_status) {
        entry.artists.push({
          position: row.artist_position !== null ? Number(row.artist_position) : 0,
          artist: {
            id: row.artist_id,
            name: row.artist_name,
            country: row.artist_country,
            imagePath: row.artist_image_path,
            rating: row.artist_rating !== null ? Number(row.artist_rating) : null,
            notes: row.artist_notes ?? "",
            syncStatus: row.artist_sync_status,
          },
        });
      }
    }

    hydrated = Array.from(entryMap.values());
    if (canUseRuntimeCache) {
      scheduleRuntimeCacheSet(cacheKey, hydrated, {
        ttl: LINEUP_RUNTIME_CACHE_TTL_S,
        tags: [CATALOG_CACHE_TAG, userLineupCacheTag(userId)],
        name: "user-festival-lineup",
      });
    }
  }

  return hydrated.filter((entry) =>
    matchesEntryFilters(
      {
        billingName: entry.billingName,
        subtitle: entry.subtitle,
        day: entry.day,
        stage: entry.stage,
        slots: entry.slots,
        preRating: entry.preRating,
        status: entry.status,
        preNotes: entry.preNotes,
        artists: entry.artists.map((link) => ({
          name: link.artist.name,
          rating: link.artist.rating,
          notes: link.artist.notes,
        })),
      },
      filters,
    ),
  );
}

async function assertEntryExists(entryId: string, db: PrismaClient) {
  const entry = await db.festivalEntry.findUnique({
    where: { id: entryId },
    select: {
      id: true,
      editionId: true,
      edition: { select: { startDate: true, endDate: true, year: true } },
    },
  });
  if (!entry) {
    throw new DomainError("Entrada de cartel no encontrada");
  }
  return entry;
}

function assertPreFestivalEditable(edition: {
  startDate: Date | null;
  endDate: Date | null;
  year: number;
}) {
  if (isEditionPast(edition)) {
    throw new DomainError("El festival ya ha terminado; la valoración previa es solo lectura");
  }
}

async function assertUserFollowsEdition(userId: string, editionId: string, db: PrismaClient) {
  const membership = await db.userFestivalEdition.findUnique({
    where: { userId_editionId: { userId, editionId } },
    select: { editionId: true },
  });
  if (!membership) {
    throw new ForbiddenError("Añade este festival a tus festivales para valorar esta actuación");
  }
}

/** Values a performance ("ganas de verla") with a 1..5 pre-rating or clears it. */
export async function updateEntryPreRating(
  userId: string,
  rawInput: UpdateEntryPreRatingInput,
  db: PrismaClient = getDb(),
) {
  const input = updateEntryPreRatingSchema.parse(rawInput);
  const entry = await assertEntryExists(input.entryId, db);
  await assertUserFollowsEdition(userId, entry.editionId, db);
  assertPreFestivalEditable(entry.edition);

  const existing = await db.userEntryState.findUnique({
    where: { userId_entryId: { userId, entryId: input.entryId } },
    select: { status: true },
  });

  const currentStatus = normalizeLegacyEntryState(existing?.status, null).status;
  const nextStatus = resolveStatusOnRating(currentStatus, input.preRating);
  const now = new Date();

  const updated = await db.userEntryState.upsert({
    where: { userId_entryId: { userId, entryId: input.entryId } },
    create: {
      userId,
      entryId: input.entryId,
      preRating: input.preRating,
      status: nextStatus,
      preRatedAt: input.preRating !== null ? now : null,
    },
    update: {
      preRating: input.preRating,
      status: nextStatus,
      preRatedAt: input.preRating !== null ? now : null,
    },
  });

  await invalidateUserLineupCache(userId);
  return {
    id: input.entryId,
    preRating: updated.preRating,
    status: normalizeLegacyEntryState(updated.status, updated.preRating).status,
  };
}

export async function updateEntryStatus(
  userId: string,
  rawInput: UpdateEntryStatusInput,
  db: PrismaClient = getDb(),
) {
  const input = updateEntryStatusSchema.parse(rawInput);
  const entry = await assertEntryExists(input.entryId, db);
  await assertUserFollowsEdition(userId, entry.editionId, db);
  assertPreFestivalEditable(entry.edition);

  const updated = await db.userEntryState.upsert({
    where: { userId_entryId: { userId, entryId: input.entryId } },
    create: { userId, entryId: input.entryId, status: input.status },
    update: { status: input.status },
  });

  await invalidateUserLineupCache(userId);
  return {
    id: input.entryId,
    status: normalizeLegacyEntryState(updated.status, updated.preRating).status,
  };
}

export async function updateEntryPreNotes(
  userId: string,
  rawInput: UpdateEntryPreNotesInput,
  db: PrismaClient = getDb(),
) {
  const input = updateEntryPreNotesSchema.parse(rawInput);
  const entry = await assertEntryExists(input.entryId, db);
  await assertUserFollowsEdition(userId, entry.editionId, db);
  assertPreFestivalEditable(entry.edition);

  const updated = await db.userEntryState.upsert({
    where: { userId_entryId: { userId, entryId: input.entryId } },
    create: { userId, entryId: input.entryId, preNotes: input.preNotes },
    update: { preNotes: input.preNotes },
  });

  await invalidateUserLineupCache(userId);
  return { id: input.entryId, preNotes: updated.preNotes };
}

/**
 * Updates shared schedule (`day`, `stage`, `setTime`) on `FestivalEntry` and private
 * post-concert review (`liveRating`, `liveNotes`) on `UserEntryState` for `userId`.
 */
export async function updateEntrySchedule(
  userId: string,
  rawInput: UpdateEntryScheduleInput,
  db: PrismaClient = getDb(),
  options: { allowSharedSchedule?: boolean } = {},
) {
  const input = updateEntryScheduleSchema.parse(rawInput);

  const existing = await db.festivalEntry.findUnique({
    where: { id: input.entryId },
    select: { id: true, editionId: true, day: true, stage: true, setTime: true, slots: true },
  });
  if (!existing) {
    throw new DomainError("Entrada de cartel no encontrada");
  }

  const existingSlots = parseEntrySlots(existing.slots, {
    day: existing.day,
    stage: existing.stage,
    setTime: existing.setTime,
  });

  let nextSerialized: ReturnType<typeof serializeEntrySlots>;
  if (input.slots !== undefined) {
    nextSerialized = serializeEntrySlots(input.slots);
  } else if (input.day !== undefined || input.stage !== undefined || input.setTime !== undefined) {
    const first = existingSlots[0] ?? {
      day: existing.day,
      stage: existing.stage,
      setTime: existing.setTime,
    };
    const updatedPrimary = {
      day: input.day !== undefined ? input.day || null : first.day,
      stage: input.stage !== undefined ? input.stage || null : first.stage,
      setTime: input.setTime !== undefined ? input.setTime || null : first.setTime,
    };
    const remaining = existingSlots.slice(1);
    nextSerialized = serializeEntrySlots([updatedPrimary, ...remaining]);
  } else {
    nextSerialized = serializeEntrySlots(existingSlots);
  }

  const modifiesShared =
    nextSerialized.day !== existing.day ||
    nextSerialized.stage !== existing.stage ||
    nextSerialized.setTime !== existing.setTime ||
    !areSlotListsEqual(existingSlots, nextSerialized.slots);

  const allowSharedSchedule = options.allowSharedSchedule === true;

  if (modifiesShared && !allowSharedSchedule) {
    throw new ForbiddenError("Solo un administrador puede modificar los horarios del cartel");
  }

  const sharedData: {
    day?: string | null;
    stage?: string | null;
    setTime?: string | null;
    slots?: string;
  } = {};

  if (allowSharedSchedule && modifiesShared) {
    sharedData.day = nextSerialized.day;
    sharedData.stage = nextSerialized.stage;
    sharedData.setTime = nextSerialized.setTime;
    sharedData.slots = nextSerialized.slotsJson;
  }

  const hasSharedUpdate = Object.keys(sharedData).length > 0;
  const hasPersonalUpdate = input.liveRating !== undefined || input.liveNotes !== undefined;

  if (hasPersonalUpdate) {
    await assertUserFollowsEdition(userId, existing.editionId, db);
  }

  const { updatedEntry, personalState } = await db.$transaction(async (tx) => {
    const nextEntry = hasSharedUpdate
      ? await tx.festivalEntry.update({
          where: { id: input.entryId },
          data: sharedData,
        })
      : existing;

    if (hasPersonalUpdate) {
      const upserted = await tx.userEntryState.upsert({
        where: { userId_entryId: { userId, entryId: input.entryId } },
        create: {
          userId,
          entryId: input.entryId,
          liveRating: input.liveRating ?? null,
          liveNotes: input.liveNotes ?? "",
          liveRatedAt:
            input.liveRating !== undefined && input.liveRating !== null ? new Date() : null,
        },
        update: {
          ...(input.liveRating !== undefined ? { liveRating: input.liveRating } : {}),
          ...(input.liveNotes !== undefined ? { liveNotes: input.liveNotes } : {}),
          ...(input.liveRating !== undefined
            ? { liveRatedAt: input.liveRating !== null ? new Date() : null }
            : {}),
        },
      });
      return {
        updatedEntry: nextEntry,
        personalState: { liveRating: upserted.liveRating, liveNotes: upserted.liveNotes },
      };
    }

    const current = await tx.userEntryState.findUnique({
      where: { userId_entryId: { userId, entryId: input.entryId } },
    });
    return {
      updatedEntry: nextEntry,
      personalState: {
        liveRating: current?.liveRating ?? null,
        liveNotes: current?.liveNotes ?? "",
      },
    };
  });

  if (hasSharedUpdate) {
    await invalidateCatalogCache();
  } else if (hasPersonalUpdate) {
    await invalidateUserLineupCache(userId);
  }

  return {
    id: updatedEntry.id,
    day: updatedEntry.day,
    stage: updatedEntry.stage,
    setTime: updatedEntry.setTime,
    slots: parseEntrySlots(updatedEntry.slots, {
      day: updatedEntry.day,
      stage: updatedEntry.stage,
      setTime: updatedEntry.setTime,
    }),
    liveRating: personalState.liveRating,
    liveNotes: personalState.liveNotes,
  };
}

/**
 * Admin-only: rewires the artists linked to an existing entry (or splits/merges a
 * collaboration), creating & enqueueing new artists while preserving every entry and
 * user state.
 */
export async function updateEntryArtists(
  rawInput: UpdateEntryArtistsInput,
  options: { db?: PrismaClient; queue?: SyncQueue; enqueueSync?: boolean } = {},
) {
  const input = updateEntryArtistsSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const shouldEnqueue = options.enqueueSync ?? true;

  const entry = await db.festivalEntry.findUnique({
    where: { id: input.entryId },
    select: {
      id: true,
      editionId: true,
      artists: { select: { artistId: true } },
    },
  });
  if (!entry) {
    throw new DomainError("Entrada de cartel no encontrada");
  }
  const previousArtistIds = entry.artists.map((link) => link.artistId);

  const normalizedNames = input.artistNames
    .map((name) => ({ displayName: name.trim(), normalized: normalizeArtistName(name) }))
    .filter((item) => item.normalized.length > 0);

  if (normalizedNames.length === 0) {
    throw new DomainError("La actuación debe tener al menos un artista");
  }

  const uniqueNames = Array.from(
    new Map(normalizedNames.map((item) => [item.normalized, item])).values(),
  );

  const { createdIds: newArtistIds, orderedArtistIds } = await db.$transaction(async (tx) => {
    const uniqueNormalized = uniqueNames.map((item) => item.normalized);
    const [existingArtists, existingAliases] = await Promise.all([
      tx.artist.findMany({
        where: { normalizedName: { in: uniqueNormalized } },
        select: { id: true, normalizedName: true },
      }),
      tx.artistAlias.findMany({
        where: { normalizedName: { in: uniqueNormalized } },
        select: { artistId: true, normalizedName: true },
      }),
    ]);
    const artistIdByNormalized = new Map(
      existingArtists.map((artist) => [artist.normalizedName, artist.id]),
    );
    for (const alias of existingAliases) {
      if (!artistIdByNormalized.has(alias.normalizedName)) {
        artistIdByNormalized.set(alias.normalizedName, alias.artistId);
      }
    }

    const createdIds: string[] = [];
    for (const item of uniqueNames) {
      if (artistIdByNormalized.has(item.normalized)) {
        continue;
      }
      const id = randomUUID();
      await tx.artist.create({
        data: {
          id,
          name: item.displayName,
          normalizedName: item.normalized,
          syncStatus: "PENDING",
        },
      });
      artistIdByNormalized.set(item.normalized, id);
      createdIds.push(id);
    }

    const ordered = uniqueNames.map((item) => artistIdByNormalized.get(item.normalized));
    if (ordered.some((id) => !id)) {
      throw new DomainError("No se pudieron resolver los artistas de la actuación");
    }
    const resolvedIds = Array.from(new Set(ordered as string[]));

    await tx.festivalEntryArtist.deleteMany({ where: { entryId: input.entryId } });
    await tx.festivalEntryArtist.createMany({
      data: resolvedIds.map((artistId, position) => ({
        entryId: input.entryId,
        artistId,
        position,
      })),
    });

    await tx.festivalEntry.update({
      where: { id: input.entryId },
      data: {
        billingName: input.billingName,
        subtitle: input.subtitle,
      },
    });

    return { createdIds, orderedArtistIds: resolvedIds };
  });

  if (shouldEnqueue && newArtistIds.length > 0) {
    const queue = options.queue ?? getSyncQueue();
    queue.enqueueMany(newArtistIds);
  }

  const affectedArtistIds = Array.from(new Set([...previousArtistIds, ...orderedArtistIds]));
  await invalidateCatalogCache(affectedArtistIds.map((id) => `artist:${id}`));

  return { id: input.entryId, artistIds: orderedArtistIds };
}

interface EntryDetailAlbumRow {
  id: string;
  artist_id: string;
  mbid: string | null;
  title: string;
  release_year: number | null;
  release_type: "ALBUM" | "EP" | "LIVE" | "OTHER";
  cover_path: string | null;
  artist_credit: string | null;
  credited_artist_mbids: string;
  is_pinned: boolean | number | null;
}

function toEntryAlbumRow(album: {
  id: string;
  artistId: string;
  mbid: string | null;
  title: string;
  releaseYear: number | null;
  releaseType: "ALBUM" | "EP" | "LIVE" | "OTHER";
  coverPath: string | null;
  artistCredit: string | null;
  creditedArtistMbids: string;
  userStates: Array<{ isPinned: boolean }>;
}): EntryDetailAlbumRow {
  const state = album.userStates[0];
  return {
    id: album.id,
    artist_id: album.artistId,
    mbid: album.mbid,
    title: album.title,
    release_year: album.releaseYear,
    release_type: album.releaseType,
    cover_path: album.coverPath,
    artist_credit: album.artistCredit,
    credited_artist_mbids: album.creditedArtistMbids,
    is_pinned: state?.isPinned ?? false,
  };
}

interface EntryDetailAppearanceRow {
  artist_id: string;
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
  slots: string | null;
  pre_rating: number | null;
  entry_status: PrismaArtistStatus | null;
  live_rating: number | null;
  live_notes: string;
  is_collaboration: string | null;
  in_my_festivals: string | null;
}

export async function getEntryDetail(userId: string, entryId: string, db: PrismaClient = getDb()) {
  const entry = await db.festivalEntry.findUnique({
    where: { id: entryId },
    select: {
      id: true,
      editionId: true,
      billingName: true,
      subtitle: true,
      day: true,
      stage: true,
      setTime: true,
      slots: true,
      artists: {
        orderBy: { position: "asc" },
        select: { artistId: true },
      },
      edition: {
        select: {
          id: true,
          slug: true,
          year: true,
          startDate: true,
          endDate: true,
          festival: { select: { slug: true, name: true } },
        },
      },
    },
  });
  if (!entry) {
    return null;
  }

  const artistIds = entry.artists.map((link) => link.artistId);

  const [entryState, artists, artistStates, albumRows, friendIds, userEditionMembership] =
    await Promise.all([
      db.userEntryState.findUnique({
        where: { userId_entryId: { userId, entryId } },
        select: {
          status: true,
          preRating: true,
          preNotes: true,
          liveRating: true,
          liveNotes: true,
        },
      }),
      db.artist.findMany({
        where: { id: { in: artistIds } },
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
      artistIds.length > 0
        ? db.userArtistState.findMany({
            where: { userId, artistId: { in: artistIds } },
            select: { artistId: true, rating: true, notes: true },
          })
        : Promise.resolve([]),
      artistIds.length > 0
        ? db.album
            .findMany({
              where: { artistId: { in: artistIds } },
              select: {
                id: true,
                artistId: true,
                mbid: true,
                title: true,
                releaseYear: true,
                releaseType: true,
                coverPath: true,
                artistCredit: true,
                creditedArtistMbids: true,
                userStates: {
                  where: { userId },
                  take: 1,
                  select: { isPinned: true },
                },
              },
              orderBy: [{ releaseYear: "desc" }, { title: "asc" }],
            })
            .then((albums) => albums.map(toEntryAlbumRow))
        : Promise.resolve([] as EntryDetailAlbumRow[]),
      getAcceptedFriendIds(userId, db),
      db.userFestivalEdition.findUnique({
        where: { userId_editionId: { userId, editionId: entry.editionId } },
        select: { editionId: true },
      }),
    ]);

  const artistById = new Map(artists.map((artist) => [artist.id, artist]));
  const artistStateById = new Map(artistStates.map((state) => [state.artistId, state]));

  const albumsByArtist = new Map<string, EntryDetailAlbumRow[]>();
  for (const row of albumRows) {
    const list = albumsByArtist.get(row.artist_id) ?? [];
    list.push(row);
    albumsByArtist.set(row.artist_id, list);
  }

  const partition = partitionEntryDiscography(
    artistIds
      .map((artistId) => artistById.get(artistId))
      .filter((artist): artist is NonNullable<typeof artist> => Boolean(artist))
      .map((artist) => ({
        id: artist.id,
        name: artist.name,
        mbid: artist.mbid,
        albums: (albumsByArtist.get(artist.id) ?? []).map((row) => ({
          id: row.id,
          title: row.title,
          releaseYear: row.release_year !== null ? Number(row.release_year) : null,
          releaseType: row.release_type,
          isPinned: Boolean(row.is_pinned),
          mbid: row.mbid,
          coverPath: row.cover_path,
          artistCredit: row.artist_credit,
          creditedArtistMbids: row.credited_artist_mbids,
        })),
      })),
  );

  const [appearanceLinks, friendStates, myMemberships, friendUsers] = await Promise.all([
    artistIds.length > 0
      ? db.festivalEntryArtist.findMany({
          where: { artistId: { in: artistIds } },
          select: {
            artistId: true,
            entry: {
              select: {
                id: true,
                billingName: true,
                subtitle: true,
                day: true,
                stage: true,
                setTime: true,
                slots: true,
                edition: {
                  select: {
                    id: true,
                    slug: true,
                    year: true,
                    festival: { select: { slug: true, name: true } },
                  },
                },
                userStates: {
                  where: { userId },
                  take: 1,
                  select: { preRating: true, status: true, liveRating: true, liveNotes: true },
                },
                _count: { select: { artists: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
    friendIds.length > 0
      ? db.userEntryState.findMany({
          where: {
            entryId,
            userId: { in: friendIds },
          },
          select: {
            userId: true,
            status: true,
            preRating: true,
            liveRating: true,
            updatedAt: true,
          },
        })
      : Promise.resolve([]),
    db.userFestivalEdition.findMany({
      where: { userId },
      select: { editionId: true },
    }),
    friendIds.length > 0
      ? db.user.findMany({
          where: { id: { in: friendIds }, isActive: true },
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarPath: true,
            ratingsVisibility: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const myEditionIds = new Set(myMemberships.map((membership) => membership.editionId));
  const appearanceRows: EntryDetailAppearanceRow[] = appearanceLinks.map((link) => {
    const linkedEntry = link.entry;
    const state = linkedEntry.userStates[0];
    return {
      artist_id: link.artistId,
      entry_id: linkedEntry.id,
      edition_id: linkedEntry.edition.id,
      edition_slug: linkedEntry.edition.slug,
      edition_year: Number(linkedEntry.edition.year),
      festival_slug: linkedEntry.edition.festival.slug,
      festival_name: linkedEntry.edition.festival.name,
      billing_name: linkedEntry.billingName,
      subtitle: linkedEntry.subtitle,
      day: linkedEntry.day,
      stage: linkedEntry.stage,
      set_time: linkedEntry.setTime,
      slots: linkedEntry.slots,
      pre_rating: state?.preRating ?? null,
      entry_status: state?.status ?? null,
      live_rating: state?.liveRating ?? null,
      live_notes: state?.liveNotes ?? "",
      is_collaboration: linkedEntry._count.artists > 1 ? "1" : null,
      in_my_festivals: myEditionIds.has(linkedEntry.edition.id) ? "1" : null,
    };
  });
  appearanceRows.sort((a, b) => b.edition_year - a.edition_year);

  const friendUserById = new Map(friendUsers.map((friend) => [friend.id, friend]));
  const friendEntryReviews = friendStates
    .map((state) => {
      const friend = friendUserById.get(state.userId);
      if (!friend) {
        return null;
      }
      const canSeeRatings = friend.ratingsVisibility === "FRIENDS";
      const normalizedFriendState = normalizeLegacyEntryState(state.status, state.preRating);
      const visiblePreRating = canSeeRatings ? normalizedFriendState.preRating : null;
      const visibleLiveRating = canSeeRatings ? state.liveRating : null;
      if (visiblePreRating === null && visibleLiveRating === null) {
        return null;
      }
      return {
        userId: friend.id,
        username: friend.username,
        displayName: friend.displayName,
        avatarPath: friend.avatarPath,
        preRating: visiblePreRating,
        liveRating: visibleLiveRating,
        updatedAt: state.updatedAt.toISOString(),
      };
    })
    .filter((review): review is NonNullable<typeof review> => review !== null)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));

  const toPartitionedAlbumDTO = (album: {
    id: string;
    mbid?: string | null;
    title: string;
    releaseYear: number | null;
    releaseType: "ALBUM" | "EP" | "LIVE" | "OTHER";
    coverPath: string | null;
    isPinned: boolean;
    artistCredit?: string | null;
  }) => ({
    id: album.id,
    mbid: album.mbid ?? null,
    title: album.title,
    releaseYear: album.releaseYear,
    releaseType: album.releaseType,
    coverPath: album.coverPath,
    isPinned: album.isPinned,
    artistCredit: album.artistCredit ?? null,
  });

  const appearancesByArtist = new Map<string, EntryDetailAppearanceRow[]>();
  for (const row of appearanceRows) {
    const list = appearancesByArtist.get(row.artist_id) ?? [];
    list.push(row);
    appearancesByArtist.set(row.artist_id, list);
  }

  const normalizedEntryState = normalizeLegacyEntryState(entryState?.status, entryState?.preRating);

  const entrySlots = parseEntrySlots(entry.slots, {
    day: entry.day,
    stage: entry.stage,
    setTime: entry.setTime,
  });

  return {
    id: entry.id,
    festivalId: entry.editionId,
    festivalSlug: entry.edition.slug,
    festivalBrandSlug: entry.edition.festival.slug,
    festivalName: entry.edition.festival.name,
    festivalYear: Number(entry.edition.year),
    isFestivalPast: isEditionPast(entry.edition),
    isInMyFestivals: Boolean(userEditionMembership),
    billingName: entry.billingName,
    subtitle: entry.subtitle,
    day: entrySlots[0]?.day ?? entry.day,
    stage: entrySlots[0]?.stage ?? entry.stage,
    setTime: entrySlots[0]?.setTime ?? entry.setTime,
    slots: entrySlots,
    status: normalizedEntryState.status,
    preRating: normalizedEntryState.preRating,
    preNotes: entryState?.preNotes ?? "",
    liveRating: entryState?.liveRating ?? null,
    liveNotes: entryState?.liveNotes ?? "",
    jointAlbums: partition.jointAlbums.map(toPartitionedAlbumDTO),
    individualShelves: partition.individualShelves.map((shelf) => ({
      artistId: shelf.artistId,
      artistName: shelf.artistName,
      albums: shelf.albums.map(toPartitionedAlbumDTO),
    })),
    artists: artistIds
      .map((artistId) => artistById.get(artistId))
      .filter((artist): artist is NonNullable<typeof artist> => Boolean(artist))
      .map((artist) => ({
        id: artist.id,
        name: artist.name,
        mbid: artist.mbid,
        country: artist.country,
        bio: artist.bio,
        imagePath: artist.imagePath,
        rating: artistStateById.get(artist.id)?.rating ?? null,
        notes: artistStateById.get(artist.id)?.notes ?? "",
        syncStatus: artist.syncStatus,
        syncError: artist.syncError,
        albums:
          partition.individualShelves
            .find((shelf) => shelf.artistId === artist.id)
            ?.albums.map(toPartitionedAlbumDTO) ?? [],
        appearances: (appearancesByArtist.get(artist.id) ?? []).map((row) => {
          const normalizedRow = normalizeLegacyEntryState(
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
            slots: parseEntrySlots(row.slots, {
              day: row.day,
              stage: row.stage,
              setTime: row.set_time,
            }),
            preRating: normalizedRow.preRating,
            status: normalizedRow.status,
            isCollaboration: row.is_collaboration !== null,
            liveRating: row.live_rating !== null ? Number(row.live_rating) : null,
            liveNotes: row.live_notes,
            isInMyFestivals: row.in_my_festivals !== null,
          };
        }),
      })),
    friendReviews: friendEntryReviews,
  };
}

export async function deleteFestivalEntry(rawInput: DeleteEntryInput, db: PrismaClient = getDb()) {
  const input = deleteEntrySchema.parse(rawInput);
  try {
    const deleted = await db.festivalEntry.delete({
      where: { id: input.entryId },
    });
    await invalidateCatalogCache();
    return deleted;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      throw new DomainError("Entrada de cartel no encontrada");
    }
    throw error;
  }
}
