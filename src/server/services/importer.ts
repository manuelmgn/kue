import { randomUUID } from "node:crypto";
import { normalizeArtistName } from "@/domain/artist-matching";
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

function buildEntrySlotKey(
  billingName: string,
  day: string | null | undefined,
  stage: string | null | undefined,
): string {
  return `${normalizeArtistName(billingName)}|${normalizeArtistName(day ?? "")}|${normalizeArtistName(stage ?? "")}`;
}

export interface ImportLineupResult {
  createdEntriesCount: number;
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
            select: { billingName: true, day: true, stage: true },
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

        const existingBillings = new Set(
          existingEntries.map((entry) =>
            buildEntrySlotKey(entry.billingName, entry.day, entry.stage),
          ),
        );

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
          sortOrder: number;
        }> = [];
        const entryArtistsToCreate: Array<{
          entryId: string;
          artistId: string;
          position: number;
        }> = [];

        for (const row of includedRows) {
          const normalizedBilling = normalizeArtistName(row.billingName);
          const slotKey = buildEntrySlotKey(row.billingName, row.day, row.stage);
          if (normalizedBilling && existingBillings.has(slotKey)) {
            continue;
          }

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

          const entryId = randomUUID();
          entriesToCreate.push({
            id: entryId,
            editionId: input.festivalId,
            billingName: row.billingName,
            subtitle: row.subtitle,
            day: row.day,
            stage: row.stage,
            setTime: row.setTime,
            sortOrder: nextSortOrder,
          });

          for (let position = 0; position < resolvedArtistIds.length; position += 1) {
            const artistId = resolvedArtistIds[position];
            if (artistId) {
              entryArtistsToCreate.push({ entryId, artistId, position });
            }
          }

          if (normalizedBilling) {
            existingBillings.add(slotKey);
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

        return {
          createdEntriesCount: entriesToCreate.length,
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

  if (txResult.createdEntriesCount > 0) {
    await invalidateCatalogCache();
  }

  if (!options.suppressNotifications && txResult.createdEntriesCount > 0) {
    await notifyFestivalLineupUpdated(
      input.festivalId,
      { addedCount: txResult.createdEntriesCount, updatedCount: 0 },
      { excludeUserId: options.actorUserId ?? null, db },
    );
  }

  return txResult;
}
