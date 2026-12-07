import { normalizeArtistName } from "./artist-matching";
import type { EntryScheduleSlot } from "./entry-slots";
import type { ArtistStatus, RatingFilter, StatusFilter } from "./schemas";

/** Global, festival-independent artist data shown as reference inside an entry. */
export interface RateableArtist {
  name: string;
  rating: number | null;
  notes: string;
}

/**
 * A festival performance (`FestivalEntry`) is triaged by its own `preRating`,
 * `status` and `preNotes`, never by the global artist states.
 */
export interface FilterableEntry {
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  slots?: ReadonlyArray<EntryScheduleSlot>;
  preRating: number | null;
  liveRating?: number | null;
  status: ArtistStatus;
  preNotes: string;
  liveNotes?: string;
  artists: ReadonlyArray<RateableArtist>;
}

export interface EntryFilterCriteria {
  query?: string;
  status?: StatusFilter;
  rating?: RatingFilter;
  useLiveRating?: boolean;
}

export interface ShelfAlbum {
  id: string;
  title: string;
  releaseYear: number | null;
  isPinned: boolean;
}

export interface DiscographyAlbum extends ShelfAlbum {
  mbid: string | null;
  coverPath: string | null;
  creditedArtistMbids?: ReadonlyArray<string> | string | null;
  artistCredit?: string | null;
}

export interface DiscographyArtist<T extends DiscographyAlbum> {
  id: string;
  name: string;
  mbid?: string | null;
  albums: ReadonlyArray<T>;
}

export interface IndividualDiscographyShelf<T extends DiscographyAlbum> {
  artistId: string;
  artistName: string;
  albums: T[];
}

/**
 * Normalizes legacy persisted entry states where `DISCARDED` existed as a
 * separate status. Legacy `DISCARDED` rows are treated as unrated `PENDING`
 * rather than fabricating a rating.
 */
export function normalizeLegacyEntryState(
  status: string | null | undefined,
  preRating: number | null | undefined,
): { status: ArtistStatus; preRating: number | null } {
  if (status === "DISCARDED") {
    return { status: "PENDING", preRating: null };
  }
  const normalizedStatus: ArtistStatus =
    status === "LISTENING" || status === "RATED" ? status : "PENDING";
  return {
    status: normalizedStatus,
    preRating: preRating ?? null,
  };
}

/**
 * Convenience rules (SPEC 2.2):
 * - assigning a 1..5 rating to a PENDING or LISTENING entry promotes it to RATED;
 * - clearing the rating of a RATED entry moves it back to LISTENING, so "Valorado"
 *   never shows up without a rating.
 */
export function resolveStatusOnRating(
  currentStatus: ArtistStatus,
  newRating: number | null,
): ArtistStatus {
  if (newRating !== null && (currentStatus === "PENDING" || currentStatus === "LISTENING")) {
    return "RATED";
  }
  if (newRating === null && currentStatus === "RATED") {
    return "LISTENING";
  }
  return currentStatus;
}

export function matchesRatingFilter(rating: number | null, filter: RatingFilter): boolean {
  switch (filter) {
    case "ALL":
      return true;
    case "MUST":
      return rating !== null && rating >= 4;
    case "5":
      return rating === 5;
    case "4":
      return rating === 4;
    case "3":
      return rating === 3;
    case "LOW":
      return rating !== null && rating <= 2;
    case "UNRATED":
      return rating === null;
  }
}

export function matchesEntryFilters(
  entry: FilterableEntry,
  criteria: EntryFilterCriteria,
): boolean {
  const statusFilter = criteria.status ?? "ALL";
  const ratingFilter = criteria.rating ?? "ALL";
  const rawQuery = criteria.query?.trim() ?? "";

  if (statusFilter !== "ALL" && entry.status !== statusFilter) {
    return false;
  }

  const ratingToMatch = criteria.useLiveRating ? (entry.liveRating ?? null) : entry.preRating;
  if (!matchesRatingFilter(ratingToMatch, ratingFilter)) {
    return false;
  }

  if (rawQuery.length > 0) {
    const needle = normalizeArtistName(rawQuery);
    const haystack = [
      entry.billingName,
      entry.subtitle ?? "",
      entry.day ?? "",
      entry.stage ?? "",
      ...(entry.slots ?? []).flatMap((slot) => [
        slot.day ?? "",
        slot.stage ?? "",
        slot.setTime ?? "",
      ]),
      entry.preNotes,
      entry.liveNotes ?? "",
      ...entry.artists.flatMap((artist) => [artist.name, artist.notes]),
    ]
      .map(normalizeArtistName)
      .join(" ");

    if (!haystack.includes(needle)) {
      return false;
    }
  }

  return true;
}

export function sortAlbumsForShelf<T extends ShelfAlbum>(albums: ReadonlyArray<T>): T[] {
  return [...albums].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    const yearA = a.releaseYear ?? -1;
    const yearB = b.releaseYear ?? -1;
    if (yearA !== yearB) {
      return yearB - yearA;
    }
    return a.title.localeCompare(b.title, "es");
  });
}

function parseCreditedMbids(raw: DiscographyAlbum["creditedArtistMbids"]): string[] {
  if (!raw) {
    return [];
  }
  if (typeof raw !== "string") {
    return raw.filter((value): value is string => typeof value === "string");
  }
  try {
    const decoded: unknown = JSON.parse(raw);
    if (!Array.isArray(decoded)) {
      return [];
    }
    return decoded.filter((value): value is string => typeof value === "string");
  } catch {
    return [];
  }
}

function albumIdentity(album: DiscographyAlbum): string {
  return album.mbid ? `mbid:${album.mbid}` : `id:${album.id}`;
}

function mergeJointAlbum<T extends DiscographyAlbum>(current: T, incoming: T): T {
  return {
    ...current,
    coverPath: current.coverPath ?? incoming.coverPath,
    isPinned: current.isPinned || incoming.isPinned,
  };
}

/**
 * Splits the discographies of every artist participating in a performance into:
 * - `jointAlbums`: releases credited to two or more of those artists (by shared MBID,
 *   shared `creditedArtistMbids`, or matching names inside `artistCredit`), deduplicated;
 * - `individualShelves`: each artist's remaining releases, excluding joint albums.
 */
export function partitionEntryDiscography<T extends DiscographyAlbum>(
  artists: ReadonlyArray<DiscographyArtist<T>>,
): {
  jointAlbums: T[];
  individualShelves: Array<IndividualDiscographyShelf<T>>;
} {
  const mbidOwners = new Map<string, Set<string>>();
  for (const artist of artists) {
    for (const album of artist.albums) {
      if (!album.mbid) continue;
      const owners = mbidOwners.get(album.mbid) ?? new Set<string>();
      owners.add(artist.id);
      mbidOwners.set(album.mbid, owners);
    }
  }

  const normalizedArtistNames = artists.map((artist) => ({
    id: artist.id,
    normalized: normalizeArtistName(artist.name),
    mbid: artist.mbid ?? null,
  }));

  const jointByKey = new Map<string, T>();
  const jointKeys = new Set<string>();

  for (const artist of artists) {
    for (const album of artist.albums) {
      const credited = parseCreditedMbids(album.creditedArtistMbids);
      const matchedArtistIds = new Set<string>();

      for (const candidate of normalizedArtistNames) {
        const mbidMatch = candidate.mbid !== null && credited.includes(candidate.mbid);
        const nameMatch =
          candidate.normalized.length > 0 &&
          album.artistCredit !== null &&
          album.artistCredit !== undefined &&
          normalizeArtistName(album.artistCredit).includes(candidate.normalized);
        if (mbidMatch || nameMatch) {
          matchedArtistIds.add(candidate.id);
        }
      }

      const sharedMbid = album.mbid !== null && (mbidOwners.get(album.mbid)?.size ?? 0) > 1;

      if (!sharedMbid && matchedArtistIds.size < 2) {
        continue;
      }

      const key = albumIdentity(album);
      jointKeys.add(key);
      const existing = jointByKey.get(key);
      jointByKey.set(key, existing ? mergeJointAlbum(existing, album) : album);
    }
  }

  const jointAlbums = sortAlbumsForShelf(Array.from(jointByKey.values()));

  const individualShelves = artists.map((artist) => ({
    artistId: artist.id,
    artistName: artist.name,
    albums: sortAlbumsForShelf(
      artist.albums.filter((album) => !jointKeys.has(albumIdentity(album))),
    ),
  }));

  return { jointAlbums, individualShelves };
}
