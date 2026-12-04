import { DomainError, ForbiddenError } from "@/domain/errors";
import { type EntryFilterCriteria, matchesEntryFilters } from "@/domain/rating";
import {
  type DeleteEntryInput,
  deleteEntrySchema,
  type UpdateEntryScheduleInput,
  updateEntryScheduleSchema,
} from "@/domain/schemas";
import type { ArtistStatus, PrismaClient, SyncStatus } from "@/generated/prisma/client";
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

const LINEUP_RUNTIME_CACHE_TTL_S = 120;

interface FlatLineupRow {
  entry_id: string;
  edition_id: string;
  billing_name: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  set_time: string | null;
  live_rating: number | null;
  live_notes: string | null;
  artist_position: number | null;
  artist_id: string | null;
  artist_name: string | null;
  artist_country: string | null;
  artist_image_path: string | null;
  artist_sync_status: SyncStatus | null;
  artist_rating: number | null;
  artist_status: ArtistStatus | null;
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
        status: ArtistStatus;
        notes: string;
        syncStatus: SyncStatus;
      };
    }>;
  };

  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `user:${userId}:lineup:${editionId}:v1`;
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
        ues."liveRating" AS live_rating,
        ues."liveNotes" AS live_notes,
        fea."position" AS artist_position,
        a."id" AS artist_id,
        a."name" AS artist_name,
        a."country" AS artist_country,
        a."imagePath" AS artist_image_path,
        a."syncStatus" AS artist_sync_status,
        uas."rating" AS artist_rating,
        uas."status" AS artist_status,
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
        entry = {
          id: row.entry_id,
          editionId: row.edition_id,
          billingName: row.billing_name,
          subtitle: row.subtitle,
          day: row.day,
          stage: row.stage,
          setTime: row.set_time,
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
            status: row.artist_status ?? "PENDING",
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
        artists: entry.artists.map((link) => ({
          name: link.artist.name,
          rating: link.artist.rating,
          status: link.artist.status,
          notes: link.artist.notes,
        })),
      },
      filters,
    ),
  );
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
    select: { id: true, day: true, stage: true, setTime: true },
  });
  if (!existing) {
    throw new DomainError("Entrada de cartel no encontrada");
  }

  const nextDay = input.day !== undefined ? input.day || null : existing.day;
  const nextStage = input.stage !== undefined ? input.stage || null : existing.stage;
  const nextSetTime = input.setTime !== undefined ? input.setTime || null : existing.setTime;
  const modifiesShared =
    nextDay !== existing.day || nextStage !== existing.stage || nextSetTime !== existing.setTime;

  if (modifiesShared && options.allowSharedSchedule === false) {
    throw new ForbiddenError("Solo un administrador puede modificar los horarios del cartel");
  }

  const sharedData: {
    day?: string | null;
    stage?: string | null;
    setTime?: string | null;
  } = {};

  if (options.allowSharedSchedule !== false) {
    if (input.day !== undefined) {
      sharedData.day = input.day || null;
    }
    if (input.stage !== undefined) {
      sharedData.stage = input.stage || null;
    }
    if (input.setTime !== undefined) {
      sharedData.setTime = input.setTime || null;
    }
  }

  const updatedEntry =
    Object.keys(sharedData).length > 0
      ? await db.festivalEntry.update({
          where: { id: input.entryId },
          data: sharedData,
        })
      : existing;

  const hasPersonalUpdate = input.liveRating !== undefined || input.liveNotes !== undefined;
  let personalState: { liveRating: number | null; liveNotes: string };

  if (hasPersonalUpdate) {
    const upserted = await db.userEntryState.upsert({
      where: { userId_entryId: { userId, entryId: input.entryId } },
      create: {
        userId,
        entryId: input.entryId,
        liveRating: input.liveRating ?? null,
        liveNotes: input.liveNotes ?? "",
      },
      update: {
        ...(input.liveRating !== undefined ? { liveRating: input.liveRating } : {}),
        ...(input.liveNotes !== undefined ? { liveNotes: input.liveNotes } : {}),
      },
    });
    personalState = { liveRating: upserted.liveRating, liveNotes: upserted.liveNotes };
  } else {
    const current = await db.userEntryState.findUnique({
      where: { userId_entryId: { userId, entryId: input.entryId } },
    });
    personalState = {
      liveRating: current?.liveRating ?? null,
      liveNotes: current?.liveNotes ?? "",
    };
  }

  if (Object.keys(sharedData).length > 0) {
    await invalidateCatalogCache();
  } else if (hasPersonalUpdate) {
    await invalidateUserLineupCache(userId);
  }

  return {
    id: updatedEntry.id,
    day: updatedEntry.day,
    stage: updatedEntry.stage,
    setTime: updatedEntry.setTime,
    liveRating: personalState.liveRating,
    liveNotes: personalState.liveNotes,
  };
}

export async function deleteFestivalEntry(rawInput: DeleteEntryInput, db: PrismaClient = getDb()) {
  const input = deleteEntrySchema.parse(rawInput);
  const deleted = await db.festivalEntry.delete({
    where: { id: input.entryId },
  });
  await invalidateCatalogCache();
  return deleted;
}
