import { normalizeArtistName } from "./artist-matching";

export interface EntryScheduleSlot {
  day: string | null;
  stage: string | null;
  setTime: string | null;
}

export interface EntryScheduleFallback {
  day?: string | null | undefined;
  stage?: string | null | undefined;
  setTime?: string | null | undefined;
}

function cleanSlotField(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeEntrySlot(raw: EntryScheduleFallback): EntryScheduleSlot {
  return {
    day: cleanSlotField(raw.day),
    stage: cleanSlotField(raw.stage),
    setTime: cleanSlotField(raw.setTime),
  };
}

export function isSlotEmpty(slot: EntryScheduleSlot): boolean {
  return slot.day === null && slot.stage === null && slot.setTime === null;
}

export function buildSlotKey(slot: EntryScheduleSlot): string {
  return [
    normalizeArtistName(slot.day ?? ""),
    normalizeArtistName(slot.stage ?? ""),
    normalizeArtistName(slot.setTime ?? ""),
  ].join("|");
}

function fieldsCompatible(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return true;
  }
  return normalizeArtistName(a) === normalizeArtistName(b);
}

function hasMatchingNonNullField(a: EntryScheduleSlot, b: EntryScheduleSlot): boolean {
  if (
    a.day !== null &&
    b.day !== null &&
    normalizeArtistName(a.day) === normalizeArtistName(b.day)
  ) {
    return true;
  }
  if (
    a.stage !== null &&
    b.stage !== null &&
    normalizeArtistName(a.stage) === normalizeArtistName(b.stage)
  ) {
    return true;
  }
  if (
    a.setTime !== null &&
    b.setTime !== null &&
    normalizeArtistName(a.setTime) === normalizeArtistName(b.setTime)
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if two schedule slots represent the same set (either identical, or one
 * is a more detailed version of the other, e.g. `{ day: "Viernes", stage: null, setTime: null }`
 * and `{ day: "Viernes", stage: "Main", setTime: "22:00" }`).
 */
export function areSlotsCompatibleForMerge(a: EntryScheduleSlot, b: EntryScheduleSlot): boolean {
  if (isSlotEmpty(a) || isSlotEmpty(b)) {
    return false;
  }
  return (
    fieldsCompatible(a.day, b.day) &&
    fieldsCompatible(a.stage, b.stage) &&
    fieldsCompatible(a.setTime, b.setTime) &&
    hasMatchingNonNullField(a, b)
  );
}

/**
 * Merges incoming schedule slots into an existing slot list without duplicating identical
 * slots, while enriching partial slots (e.g. day-only -> day + stage + setTime) in place.
 */
export function mergeEntrySlots(
  existing: ReadonlyArray<EntryScheduleSlot>,
  incoming: ReadonlyArray<EntryScheduleSlot>,
): EntryScheduleSlot[] {
  const result: EntryScheduleSlot[] = [];

  const insertSlot = (rawSlot: EntryScheduleSlot) => {
    const slot = normalizeEntrySlot(rawSlot);
    if (isSlotEmpty(slot)) {
      return;
    }

    const incomingKey = buildSlotKey(slot);
    if (result.some((item) => buildSlotKey(item) === incomingKey)) {
      return;
    }

    const compatibleIndex = result.findIndex((item) => areSlotsCompatibleForMerge(item, slot));
    if (compatibleIndex >= 0) {
      const current = result[compatibleIndex];
      if (current) {
        result[compatibleIndex] = {
          day: current.day ?? slot.day,
          stage: current.stage ?? slot.stage,
          setTime: current.setTime ?? slot.setTime,
        };
        return;
      }
    }

    result.push(slot);
  };

  for (const slot of existing) {
    insertSlot(slot);
  }
  for (const slot of incoming) {
    insertSlot(slot);
  }

  return result;
}

/**
 * Parses a persisted JSON `slots` string (or array) with automatic fallback to legacy
 * top-level `day`/`stage`/`setTime` columns when `slots` is empty or invalid.
 */
export function parseEntrySlots(
  rawSlots: string | ReadonlyArray<EntryScheduleFallback> | null | undefined,
  fallback?: EntryScheduleFallback | null,
): EntryScheduleSlot[] {
  const parsed: EntryScheduleSlot[] = [];

  if (Array.isArray(rawSlots)) {
    for (const item of rawSlots) {
      if (item && typeof item === "object") {
        const normalized = normalizeEntrySlot(item);
        if (!isSlotEmpty(normalized)) {
          parsed.push(normalized);
        }
      }
    }
  } else if (
    typeof rawSlots === "string" &&
    rawSlots.trim().length > 0 &&
    rawSlots.trim() !== "[]"
  ) {
    try {
      const decoded: unknown = JSON.parse(rawSlots);
      if (Array.isArray(decoded)) {
        for (const item of decoded) {
          if (item && typeof item === "object") {
            const candidate = item as Record<string, unknown>;
            const normalized = normalizeEntrySlot({
              day: typeof candidate.day === "string" ? candidate.day : null,
              stage: typeof candidate.stage === "string" ? candidate.stage : null,
              setTime: typeof candidate.setTime === "string" ? candidate.setTime : null,
            });
            if (!isSlotEmpty(normalized)) {
              parsed.push(normalized);
            }
          }
        }
      }
    } catch {
      // Fall through to fallback columns if JSON is malformed
    }
  }

  if (parsed.length > 0) {
    return mergeEntrySlots([], parsed);
  }

  if (fallback) {
    const normalizedFallback = normalizeEntrySlot(fallback);
    if (!isSlotEmpty(normalizedFallback)) {
      return [normalizedFallback];
    }
  }

  return [];
}

/**
 * Serializes schedule slots for persistence while keeping the legacy primary columns
 * (`day`, `stage`, `setTime`) synchronized with `slots[0]`.
 */
export function serializeEntrySlots(rawSlots: ReadonlyArray<EntryScheduleFallback>): {
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots: EntryScheduleSlot[];
  slotsJson: string;
} {
  const slots = mergeEntrySlots(
    [],
    rawSlots.map((slot) => normalizeEntrySlot(slot)),
  );
  const primary = slots[0] ?? { day: null, stage: null, setTime: null };
  return {
    day: primary.day,
    stage: primary.stage,
    setTime: primary.setTime,
    slots,
    slotsJson: JSON.stringify(slots),
  };
}

/**
 * Returns true if two slot arrays differ in length or content (order-sensitive).
 */
export function areSlotListsEqual(
  a: ReadonlyArray<EntryScheduleSlot>,
  b: ReadonlyArray<EntryScheduleSlot>,
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) {
      return false;
    }
    if (left.day !== right.day || left.stage !== right.stage || left.setTime !== right.setTime) {
      return false;
    }
  }
  return true;
}

/**
 * Canonical identity key for an act within a single festival edition:
 * identical artist set (solo vs collaboration are distinct) + identical normalized subtitle
 * (e.g. "DJ Set" vs "Live" stay distinct; two solo sets with no subtitle merge).
 */
export function buildEntryIdentityKey(
  artistKeys: ReadonlyArray<string>,
  subtitle: string | null | undefined,
): string {
  const sortedArtists = Array.from(new Set(artistKeys.filter((key) => key.length > 0))).sort();
  if (sortedArtists.length === 0) {
    return "";
  }
  const normalizedSubtitle = normalizeArtistName(subtitle ?? "");
  return `${sortedArtists.join("|")}::${normalizedSubtitle}`;
}

export function formatSlotLabel(
  slot: EntryScheduleSlot,
  options: { tbaLabel?: string; includeDay?: boolean } = {},
): string {
  const parts: string[] = [];
  if (options.includeDay !== false) {
    const dayText = slot.day ?? options.tbaLabel ?? null;
    if (dayText) {
      parts.push(dayText);
    }
  }
  if (slot.setTime) {
    parts.push(slot.setTime);
  }
  if (slot.stage) {
    parts.push(slot.stage);
  }
  return parts.join(" · ");
}

/**
 * Builds a compact summary of an entry's schedule across all its slots for cards/lists.
 */
export function formatEntryScheduleSummary(
  entry: {
    day: string | null;
    stage: string | null;
    setTime?: string | null;
    slots?: ReadonlyArray<EntryScheduleSlot>;
  },
  tbaLabel: string,
): string {
  const slots =
    entry.slots && entry.slots.length > 0
      ? entry.slots
      : parseEntrySlots(undefined, {
          day: entry.day,
          stage: entry.stage,
          setTime: entry.setTime,
        });

  if (slots.length === 0) {
    return tbaLabel;
  }

  if (slots.length === 1) {
    const first = slots[0];
    if (!first) return tbaLabel;
    return [first.day ?? tbaLabel, first.stage].filter(Boolean).join(" · ");
  }

  const distinctDays = Array.from(
    new Set(slots.map((slot) => slot.day).filter((day): day is string => Boolean(day))),
  );
  if (distinctDays.length > 1) {
    return distinctDays.join(" / ");
  }
  const firstDay = distinctDays[0] ?? tbaLabel;
  const times = slots.map((slot) => slot.setTime).filter((t): t is string => Boolean(t));
  if (times.length > 0) {
    return `${firstDay} · ${times.join(", ")}`;
  }
  return firstDay;
}
