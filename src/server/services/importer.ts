import { randomUUID } from "node:crypto";
import { normalizeArtistName } from "@/domain/artist-matching";
import {
  areSlotListsEqual,
  buildEntryIdentityKey,
  type EntryScheduleSlot,
  mergeEntrySlots,
  parseEntrySlots,
  serializeEntrySlots,
} from "@/domain/entry-slots";
import { DomainError } from "@/domain/errors";
import { type ImportLineupInput, importLineupSchema } from "@/domain/schemas";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { invalidateCatalogCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { notifyFestivalLineupUpdated } from "@/server/services/notifications";
import { getSyncQueue, type SyncQueue } from "@/server/sync/queue";

const ARTIST_BATCH_SIZE = 200;
const ENTRY_BATCH_SIZE = 100;
const ENTRY_ARTIST_BATCH_SIZE = 250;

function chunkArray<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface ImportLineupResult {
  createdEntriesCount: number;
  updatedEntriesCount: number;
  linkedArtistsCount: number;
  newArtistsCount: number;
  enqueuedArtistIds: string[];
}

export async function importFestivalLineup(
  rawInput: ImportLineupInput,
  options: {
    db?: PrismaClient;
    queue?: SyncQueue;
    enqueueSync?: boolean;
    actorUserId?: string | null;
    suppressNotifications?: boolean;
  } = {},
): Promise<ImportLineupResult> {
  const input = importLineupSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const shouldEnqueue = options.enqueueSync ?? true;

  const edition = await db.festivalEdition.findUnique({
    where: { id: input.festivalId },
    select: { id: true },
  });
  if (!edition) {
    throw new DomainError("Edición de festival no encontrada");
  }

  const includedRows = input.rows.filter((row) => row.included);
  if (includedRows.length === 0) {
    return {
      createdEntriesCount: 0,
      updatedEntriesCount: 0,
      linkedArtistsCount: 0,
      newArtistsCount: 0,
      enqueuedArtistIds: [],
    };
  }

  const allNormalized = new Set<string>();
  for (const row of includedRows) {
    for (const rawName of row.artistNames) {
      const normalized = normalizeArtistName(rawName);
      if (normalized) {
        allNormalized.add(normalized);
      }
    }
  }

  const executeImportTransaction = () =>
    db.$transaction(
      async (tx) => {
        const [existingMax, existingEntries, existingArtists, existingAliases] = await Promise.all([
          tx.festivalEntry.aggregate({
            where: { editionId: input.festivalId },
            _max: { sortOrder: true },
          }),
          tx.festivalEntry.findMany({
            where: { editionId: input.festivalId },
            select: {
              id: true,
              billingName: true,
              subtitle: true,
              day: true,
              stage: true,
              setTime: true,
              slots: true,
              artists: {
                select: { artistId: true },
              },
            },
          }),
          tx.artist.findMany({
            where: { normalizedName: { in: Array.from(allNormalized) } },
            select: { id: true, normalizedName: true },
          }),
          tx.artistAlias.findMany({
            where: { normalizedName: { in: Array.from(allNormalized) } },
            select: { artistId: true, normalizedName: true },
          }),
        ]);

        interface ExistingEntrySlotRecord {
          id: string;
          slots: EntryScheduleSlot[];
          dirty: boolean;
        }

        const existingByIdentity = new Map<string, ExistingEntrySlotRecord>();
        for (const entry of existingEntries) {
          const identityKey = buildEntryIdentityKey(
            entry.artists.map((link) => link.artistId),
            entry.subtitle,
          );
          if (!identityKey || existingByIdentity.has(identityKey)) {
            continue;
          }
          existingByIdentity.set(identityKey, {
            id: entry.id,
            slots: parseEntrySlots(entry.slots, {
              day: entry.day,
              stage: entry.stage,
              setTime: entry.setTime,
            }),
            dirty: false,
          });
        }

        let nextSortOrder = (existingMax._max.sortOrder ?? -1) + 1;
        const artistCache = new Map<string, string>(
          existingArtists.map((artist) => [artist.normalizedName, artist.id]),
        );
        for (const alias of existingAliases) {
          if (!artistCache.has(alias.normalizedName)) {
            artistCache.set(alias.normalizedName, alias.artistId);
          }
        }
        const newArtistsToCreate: Array<{
          id: string;
          name: string;
          normalizedName: string;
          syncStatus: "PENDING";
        }> = [];
        const entriesToCreate: Array<{
          id: string;
          editionId: string;
          billingName: string;
          subtitle: string | null;
          day: string | null;
          stage: string | null;
          setTime: string | null;
          slots: string;
          sortOrder: number;
        }> = [];
        const pendingByIdentity = new Map<string, { index: number; slots: EntryScheduleSlot[] }>();
        const entryArtistsToCreate: Array<{
          entryId: string;
          artistId: string;
          position: number;
        }> = [];

        for (const row of includedRows) {
          const resolvedArtistIds: string[] = [];
          const seenInEntry = new Set<string>();
          const seenArtistIdsInEntry = new Set<string>();

          for (const rawName of row.artistNames) {
            const displayName = rawName.trim();
            const normalized = normalizeArtistName(displayName);
            if (!normalized || seenInEntry.has(normalized)) {
              continue;
            }
            seenInEntry.add(normalized);

            let artistId = artistCache.get(normalized);
            if (!artistId) {
              artistId = randomUUID();
              artistCache.set(normalized, artistId);
              newArtistsToCreate.push({
                id: artistId,
                name: displayName,
                normalizedName: normalized,
                syncStatus: "PENDING",
              });
            }

            if (!seenArtistIdsInEntry.has(artistId)) {
              seenArtistIdsInEntry.add(artistId);
              resolvedArtistIds.push(artistId);
            }
          }

          if (resolvedArtistIds.length === 0) {
            continue;
          }

          const incomingSlots =
            row.slots && row.slots.length > 0
              ? parseEntrySlots(row.slots)
              : parseEntrySlots(undefined, {
                  day: row.day,
                  stage: row.stage,
                  setTime: row.setTime,
                });

          const identityKey = buildEntryIdentityKey(resolvedArtistIds, row.subtitle);

          // Same-form act already exists in DB: merge schedule slots into the existing entry
          const existingMatch = identityKey ? existingByIdentity.get(identityKey) : undefined;
          if (existingMatch) {
            const merged = mergeEntrySlots(existingMatch.slots, incomingSlots);
            if (!areSlotListsEqual(existingMatch.slots, merged)) {
              existingMatch.slots = merged;
              existingMatch.dirty = true;
            }
            continue;
          }

          // Same-form act already queued in this import batch: merge schedule slots into it
          const pendingMatch = identityKey ? pendingByIdentity.get(identityKey) : undefined;
          if (pendingMatch) {
            const merged = mergeEntrySlots(pendingMatch.slots, incomingSlots);
            pendingMatch.slots = merged;
            const serialized = serializeEntrySlots(merged);
            const target = entriesToCreate[pendingMatch.index];
            if (target) {
              target.day = serialized.day;
              target.stage = serialized.stage;
              target.setTime = serialized.setTime;
              target.slots = serialized.slotsJson;
            }
            continue;
          }

          const serialized = serializeEntrySlots(incomingSlots);
          const entryId = randomUUID();
          const entryIndex = entriesToCreate.length;
          entriesToCreate.push({
            id: entryId,
            editionId: input.festivalId,
            billingName: row.billingName,
            subtitle: row.subtitle,
            day: serialized.day,
            stage: serialized.stage,
            setTime: serialized.setTime,
            slots: serialized.slotsJson,
            sortOrder: nextSortOrder,
          });

          for (let position = 0; position < resolvedArtistIds.length; position += 1) {
            const artistId = resolvedArtistIds[position];
            if (artistId) {
              entryArtistsToCreate.push({ entryId, artistId, position });
            }
          }

          if (identityKey) {
            pendingByIdentity.set(identityKey, { index: entryIndex, slots: serialized.slots });
          }
          nextSortOrder += 1;
        }

        // Insert in strict FK dependency order using flat bulk statements
        // (avoids Prisma 7 nested-create FK issues and N+1 timeouts on PostgreSQL/Neon)
        for (const batch of chunkArray(newArtistsToCreate, ARTIST_BATCH_SIZE)) {
          await tx.artist.createMany({ data: batch });
        }
        for (const batch of chunkArray(entriesToCreate, ENTRY_BATCH_SIZE)) {
          await tx.festivalEntry.createMany({ data: batch });
        }
        for (const batch of chunkArray(entryArtistsToCreate, ENTRY_ARTIST_BATCH_SIZE)) {
          await tx.festivalEntryArtist.createMany({ data: batch });
        }

        let updatedEntriesCount = 0;
        for (const existingRecord of existingByIdentity.values()) {
          if (!existingRecord.dirty) {
            continue;
          }
          const serialized = serializeEntrySlots(existingRecord.slots);
          await tx.festivalEntry.update({
            where: { id: existingRecord.id },
            data: {
              day: serialized.day,
              stage: serialized.stage,
              setTime: serialized.setTime,
              slots: serialized.slotsJson,
            },
          });
          updatedEntriesCount += 1;
        }

        return {
          createdEntriesCount: entriesToCreate.length,
          updatedEntriesCount,
          linkedArtistsCount: entryArtistsToCreate.length,
          newArtistsCount: newArtistsToCreate.length,
          enqueuedArtistIds: newArtistsToCreate.map((artist) => artist.id),
        };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );

  let txResult: ImportLineupResult;
  try {
    txResult = await executeImportTransaction();
  } catch (err: unknown) {
    // Retry once in a fresh transaction if a concurrent import raced on Artist.normalizedName
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      txResult = await executeImportTransaction();
    } else {
      throw err;
    }
  }

  if (shouldEnqueue && txResult.enqueuedArtistIds.length > 0) {
    const queue = options.queue ?? getSyncQueue();
    queue.enqueueMany(txResult.enqueuedArtistIds);
  }

  if (txResult.createdEntriesCount > 0 || txResult.updatedEntriesCount > 0) {
    await invalidateCatalogCache();
  }

  if (
    !options.suppressNotifications &&
    (txResult.createdEntriesCount > 0 || txResult.updatedEntriesCount > 0)
  ) {
    await notifyFestivalLineupUpdated(
      input.festivalId,
      { addedCount: txResult.createdEntriesCount, updatedCount: txResult.updatedEntriesCount },
      { excludeUserId: options.actorUserId ?? null, db },
    );
  }

  return txResult;
}
