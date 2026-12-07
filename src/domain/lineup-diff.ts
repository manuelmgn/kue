import { normalizeArtistName } from "./artist-matching";
import {
  areSlotListsEqual,
  areSlotsCompatibleForMerge,
  buildEntryIdentityKey,
  type EntryScheduleSlot,
  mergeEntrySlots,
  parseEntrySlots,
  serializeEntrySlots,
} from "./entry-slots";
import type { ParsedLineupEntry } from "./lineup-parser";

export interface ExistingFestivalEntrySnapshot {
  id: string;
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots?: EntryScheduleSlot[];
  artistNames: string[];
}

export interface LineupDiffAddedEntry extends ParsedLineupEntry {
  slots?: EntryScheduleSlot[];
}

export interface LineupDiffUpdatedEntry {
  entryId: string;
  billingName: string;
  changes: {
    subtitle?: string;
    day?: string;
    stage?: string;
    setTime?: string;
    slots?: EntryScheduleSlot[];
  };
}

export interface LineupDiffMissingEntry {
  entryId: string;
  billingName: string;
}

export interface PendingLineupDiff {
  checkedAt: string;
  sourceUrl: string;
  method:
    | "clashfinder"
    | "ical"
    | "json-ld"
    | "embedded-json"
    | "html-structured"
    | "plain-text"
    | "gemini";
  added: LineupDiffAddedEntry[];
  updated: LineupDiffUpdatedEntry[];
  missing: LineupDiffMissingEntry[];
}

function buildNormalizedIdentity(
  artistNames: ReadonlyArray<string>,
  billingName: string,
  subtitle: string | null | undefined,
): string {
  const artistKeys = artistNames
    .map((name) => normalizeArtistName(name))
    .filter((name) => name.length > 0);
  if (artistKeys.length > 0) {
    return buildEntryIdentityKey(artistKeys, subtitle);
  }
  const billingKey = normalizeArtistName(billingName);
  if (!billingKey) {
    return "";
  }
  return buildEntryIdentityKey([billingKey], subtitle);
}

function cleanOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

/**
 * Computes an idempotent, non-destructive diff between a freshly extracted festival lineup
 * and the entries currently stored in KUE.
 *
 * Rules:
 * - Never mutates or removes user ratings, notes, or artist status.
 * - Groups multiple same-form appearances (same artist set + same subtitle) into a single
 *   entry with multiple schedule slots (`slots`), while keeping distinct formats/collaborations
 *   separate.
 * - Proposes adding new schedule slots or filling previously empty metadata (`subtitle`,
 *   `day`, `stage`, `setTime`, `slots`).
 * - Entries absent from the remote source are reported in `missing` for manual review, never auto-deleted.
 */
export function computeLineupDiff(
  existingEntries: ReadonlyArray<ExistingFestivalEntrySnapshot>,
  incomingEntries: ReadonlyArray<ParsedLineupEntry>,
): Pick<PendingLineupDiff, "added" | "updated" | "missing"> {
  const byIdentityKey = new Map<string, ExistingFestivalEntrySnapshot[]>();
  const byBillingKey = new Map<string, ExistingFestivalEntrySnapshot[]>();

  for (const entry of existingEntries) {
    const identityKey = buildNormalizedIdentity(
      entry.artistNames,
      entry.billingName,
      entry.subtitle,
    );
    if (identityKey) {
      const list = byIdentityKey.get(identityKey) ?? [];
      list.push(entry);
      byIdentityKey.set(identityKey, list);
    }

    const billingKey = normalizeArtistName(entry.billingName);
    if (billingKey) {
      const list = byBillingKey.get(billingKey) ?? [];
      list.push(entry);
      byBillingKey.set(billingKey, list);
    }
  }

  interface GroupedIncomingAct {
    identityKey: string;
    billingKey: string;
    representative: ParsedLineupEntry;
    slots: EntryScheduleSlot[];
  }

  const groupedIncoming: GroupedIncomingAct[] = [];
  const groupedByKey = new Map<string, GroupedIncomingAct>();

  for (const incoming of incomingEntries) {
    const billingKey = normalizeArtistName(incoming.billingName);
    const identityKey = buildNormalizedIdentity(
      incoming.artistNames,
      incoming.billingName,
      incoming.subtitle,
    );
    const groupKey = identityKey || billingKey;
    if (!groupKey) {
      continue;
    }

    const incomingSlotList = parseEntrySlots(undefined, {
      day: incoming.day,
      stage: incoming.stage,
      setTime: incoming.setTime,
    });

    const existingGroup = groupedByKey.get(groupKey);
    if (existingGroup) {
      existingGroup.slots = mergeEntrySlots(existingGroup.slots, incomingSlotList);
      continue;
    }

    const group: GroupedIncomingAct = {
      identityKey,
      billingKey,
      representative: incoming,
      slots: incomingSlotList,
    };
    groupedByKey.set(groupKey, group);
    groupedIncoming.push(group);
  }

  const matchedExistingIds = new Set<string>();
  const added: LineupDiffAddedEntry[] = [];
  const updated: LineupDiffUpdatedEntry[] = [];

  for (const group of groupedIncoming) {
    const { representative } = group;
    const candidates =
      (group.identityKey ? byIdentityKey.get(group.identityKey) : undefined) ??
      (group.billingKey ? byBillingKey.get(group.billingKey) : undefined) ??
      [];

    const existing = candidates.find((candidate) => !matchedExistingIds.has(candidate.id)) ?? null;

    if (!existing) {
      const serialized = serializeEntrySlots(group.slots);
      added.push({
        billingName: representative.billingName.trim(),
        artistNames: representative.artistNames
          .map((name) => name.trim())
          .filter((name) => name.length > 0),
        subtitle: cleanOptionalText(representative.subtitle),
        day: serialized.day,
        stage: serialized.stage,
        setTime: serialized.setTime,
        ...(serialized.slots.length > 0 ? { slots: serialized.slots } : {}),
      });
      continue;
    }

    matchedExistingIds.add(existing.id);

    const existingSlots = parseEntrySlots(existing.slots, {
      day: existing.day,
      stage: existing.stage,
      setTime: existing.setTime,
    });

    // Only mutate slots when:
    // 1. Existing entry has no schedule yet (fill from incoming),
    // 2. Incoming lists more distinct sets than existing (artist added another set), or
    // 3. Incoming enriches a partial existing slot (e.g. day-only -> day + stage + time).
    // Never overwrite or duplicate when a single filled slot merely differs from a single incoming slot.
    let nextSlots = existingSlots;
    if (existingSlots.length === 0 && group.slots.length > 0) {
      nextSlots = group.slots;
    } else if (group.slots.length > existingSlots.length) {
      nextSlots = mergeEntrySlots(existingSlots, group.slots);
    } else if (group.slots.length > 0) {
      const compatibleIncoming = group.slots.filter((incomingSlot) =>
        existingSlots.some((existingSlot) =>
          areSlotsCompatibleForMerge(existingSlot, incomingSlot),
        ),
      );
      if (compatibleIncoming.length > 0) {
        nextSlots = mergeEntrySlots(existingSlots, compatibleIncoming);
      }
    }

    const slotsChanged = !areSlotListsEqual(existingSlots, nextSlots);
    const primaryMerged = nextSlots[0] ?? { day: null, stage: null, setTime: null };

    const changes: LineupDiffUpdatedEntry["changes"] = {};
    const nextSubtitle = cleanOptionalText(representative.subtitle);

    if (!cleanOptionalText(existing.subtitle) && nextSubtitle) {
      changes.subtitle = nextSubtitle;
    }
    if (!cleanOptionalText(existing.day) && primaryMerged.day) {
      changes.day = primaryMerged.day;
    }
    if (!cleanOptionalText(existing.stage) && primaryMerged.stage) {
      changes.stage = primaryMerged.stage;
    }
    if (!cleanOptionalText(existing.setTime) && primaryMerged.setTime) {
      changes.setTime = primaryMerged.setTime;
    }
    if (slotsChanged && nextSlots.length > 1) {
      changes.slots = nextSlots;
    }

    if (Object.keys(changes).length > 0) {
      updated.push({
        entryId: existing.id,
        billingName: existing.billingName,
        changes,
      });
    }
  }

  const missing: LineupDiffMissingEntry[] = [];
  if (incomingEntries.length > 0) {
    for (const existing of existingEntries) {
      if (!matchedExistingIds.has(existing.id)) {
        missing.push({
          entryId: existing.id,
          billingName: existing.billingName,
        });
      }
    }
  }

  return { added, updated, missing };
}

export function hasPendingDiffChanges(
  diff: Pick<PendingLineupDiff, "added" | "updated" | "missing"> | null | undefined,
): boolean {
  if (!diff) {
    return false;
  }
  return diff.added.length > 0 || diff.updated.length > 0 || diff.missing.length > 0;
}
