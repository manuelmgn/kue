import { z } from "zod";

export const ALL_MUSIC_SERVICES = [
  "appleMusic",
  "spotify",
  "qobuz",
  "amazonMusic",
  "youtube",
  "youtubeLive",
] as const;

export type MusicServiceId = (typeof ALL_MUSIC_SERVICES)[number];

export const ALBUM_MUSIC_SERVICES = [
  "appleMusic",
  "spotify",
  "qobuz",
  "amazonMusic",
  "youtube",
] as const;
export type AlbumMusicServiceId = (typeof ALBUM_MUSIC_SERVICES)[number];

export const MIN_MUSIC_SERVICES = 2;
export const MAX_MUSIC_SERVICES = 5;

export const DEFAULT_MUSIC_SERVICES: readonly MusicServiceId[] = [
  "appleMusic",
  "spotify",
  "qobuz",
  "youtube",
  "youtubeLive",
];

const VALID_SERVICE_SET = new Set<string>(ALL_MUSIC_SERVICES);
const ALBUM_SERVICE_SET = new Set<string>(ALBUM_MUSIC_SERVICES);

export const musicServiceIdSchema = z.enum(ALL_MUSIC_SERVICES);

export const updateMusicServicesSchema = z.object({
  services: z
    .array(musicServiceIdSchema)
    .transform((items) => Array.from(new Set(items)))
    .refine(
      (items) => items.length >= MIN_MUSIC_SERVICES && items.length <= MAX_MUSIC_SERVICES,
      `Selecciona entre ${MIN_MUSIC_SERVICES} y ${MAX_MUSIC_SERVICES} servicios de música`,
    ),
});

export type UpdateMusicServicesInput = z.input<typeof updateMusicServicesSchema>;

export const MUSIC_SERVICE_LABELS: Record<MusicServiceId, string> = {
  appleMusic: "Apple Music",
  spotify: "Spotify",
  qobuz: "Qobuz",
  amazonMusic: "Amazon Music",
  youtube: "YouTube",
  youtubeLive: "YouTube Live",
};

/**
 * Safely parses the serialized JSON array stored in `User.musicServices`.
 * Falls back to `DEFAULT_MUSIC_SERVICES` if missing, malformed, or below the minimum.
 */
export function parseUserMusicServices(raw: string | null | undefined): MusicServiceId[] {
  if (!raw) {
    return [...DEFAULT_MUSIC_SERVICES];
  }
  try {
    const decoded = JSON.parse(raw);
    if (!Array.isArray(decoded)) {
      return [...DEFAULT_MUSIC_SERVICES];
    }
    const valid: MusicServiceId[] = [];
    for (const item of decoded) {
      if (
        typeof item === "string" &&
        VALID_SERVICE_SET.has(item) &&
        !valid.includes(item as MusicServiceId)
      ) {
        valid.push(item as MusicServiceId);
      }
    }
    if (valid.length < MIN_MUSIC_SERVICES || valid.length > MAX_MUSIC_SERVICES) {
      return [...DEFAULT_MUSIC_SERVICES];
    }
    return valid;
  } catch {
    return [...DEFAULT_MUSIC_SERVICES];
  }
}

/**
 * Filters a user's selected services to those applicable to individual albums
 * (excluding `youtubeLive`, which is performance/live-set specific).
 */
export function getAlbumServicesFromSelection(
  selected: ReadonlyArray<MusicServiceId>,
): AlbumMusicServiceId[] {
  return selected.filter((id): id is AlbumMusicServiceId => ALBUM_SERVICE_SET.has(id));
}
