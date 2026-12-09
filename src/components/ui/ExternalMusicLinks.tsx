"use client";

import { useMusicServices } from "@/components/features/MusicServicesContext";
import { getAlbumExternalLinks, getArtistExternalLinks } from "@/domain/external-links";
import {
  type AlbumMusicServiceId,
  getAlbumServicesFromSelection,
  MUSIC_SERVICE_LABELS,
  type MusicServiceId,
} from "@/domain/music-services";

interface ExternalMusicLinksProps {
  /** Artist or joint performance name used to build external search links. */
  query: string;
  /** Optional MusicBrainz ID for resolving exact streaming artist pages. */
  mbid?: string | null | undefined;
  /** Optional explicit list of active services (defaults to the user's saved preferences). */
  services?: ReadonlyArray<MusicServiceId>;
  /** Compact variant for dense artist cards vs standard bar. */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ExternalMusicLinksProps["size"]>, string> = {
  sm: "px-1.5 py-2 text-[0.62rem]",
  md: "px-2 py-2.5 text-[0.65rem]",
  lg: "px-2 py-3 text-[0.68rem]",
};

/**
 * Compact cross-platform Apple logo SVG + "M ↗" label that renders identically
 * on iOS, Android, Windows, macOS, and Linux without relying on the Apple PUA glyph.
 */
export function AppleMusicShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 14 17"
        className="-mt-[0.12em] h-[0.95em] w-auto shrink-0 fill-current"
      >
        <path d="M11.63 9.03c-.02-1.83 1.49-2.71 1.56-2.75-.85-1.25-2.18-1.41-2.65-1.43-1.12-.11-2.2.66-2.77.66-.57 0-1.46-.65-2.4-.63-1.23.02-2.37.72-3 1.82-1.28 2.22-.33 5.51.92 7.31.61.88 1.34 1.87 2.3 1.84.92-.04 1.27-.6 2.39-.6 1.11 0 1.43.6 2.4.58.99-.02 1.62-.9 2.22-1.78.7-1.02.99-2.01 1.01-2.06-.02-.01-1.95-.75-1.98-2.96ZM9.82 3.67c.51-.62.85-1.48.76-2.34-.73.03-1.62.49-2.14 1.1-.47.54-.88 1.42-.77 2.26.82.06 1.65-.42 2.15-1.02Z" />
      </svg>
      <span>M ↗</span>
    </span>
  );
}

/**
 * Compact monochrome Spotify icon + "↗" label.
 */
export function SpotifyShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-[0.95em] w-auto shrink-0 fill-current"
      >
        <path d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0Zm3.67 11.54a.62.62 0 0 1-.86.2c-2.35-1.43-5.31-1.76-8.8-.96a.62.62 0 0 1-.28-1.22c3.82-.87 7.1-.5 9.74 1.12a.62.62 0 0 1 .2.86Zm.98-2.18a.78.78 0 0 1-1.07.26c-2.69-1.65-6.79-2.13-9.97-1.17a.78.78 0 1 1-.45-1.5c3.63-1.1 8.15-.57 11.23 1.33a.78.78 0 0 1 .26 1.08Zm.08-2.27C9.5 5.18 4.18 5 1.1 5.93a.94.94 0 0 1-.54-1.8c3.54-1.07 9.42-.86 13.13 1.34a.94.94 0 0 1-.96 1.62Z" />
      </svg>
      <span>S ↗</span>
    </span>
  );
}

/**
 * Compact monochrome Qobuz disc/Q icon + "↗" label.
 */
export function QobuzShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-[0.95em] w-auto shrink-0 fill-current"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M8 1a7 7 0 1 0 3.74 12.92l1.64 1.64 1.18-1.18-1.64-1.64A7 7 0 0 0 8 1Zm0 2.1a4.9 4.9 0 1 0 2.86 8.88l-.92-.92a3.6 3.6 0 1 1 1.12-1.12l.92.92A4.9 4.9 0 0 0 8 3.1ZM8 6.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z"
        />
      </svg>
      <span>Q ↗</span>
    </span>
  );
}

/**
 * Compact monochrome Amazon Music smile-arrow SVG + "A ↗" label.
 */
export function AmazonMusicShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 20 12"
        className="h-[0.75em] w-auto shrink-0 fill-current"
      >
        <path d="M16.2 7.8C13.6 9.8 9.9 10.8 6.6 10.8 3.9 10.8 1.5 9.8.2 8.2c-.2-.2 0-.5.2-.3 1.9 1.1 4.2 1.8 6.6 1.8 2.8 0 5.9-.9 8.4-2.5.4-.2.8.2.8.6Zm1.1-1.3c-.3-.4-2.2-.2-3-.1-.3 0-.3-.2-.1-.4 1.5-1 3.9-.7 4.2-.4.3.4-.1 2.8-1.5 3.9-.2.2-.4.1-.3-.2.3-.8 1-2.4.7-2.8Z" />
      </svg>
      <span>A ↗</span>
    </span>
  );
}

/**
 * Compact cross-platform YouTube play-button SVG + "↗" label using an even-odd
 * cutout so it adapts to light/dark themes and hover states automatically.
 */
export function YouTubeShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 17"
        className="h-[0.95em] w-auto shrink-0 fill-current"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M23.5 2.66a3.02 3.02 0 0 0-2.12-2.14C19.5 0 12 0 12 0S4.5 0 2.62.52A3.02 3.02 0 0 0 .5 2.66 31.6 31.6 0 0 0 0 8.5a31.6 31.6 0 0 0 .5 5.84 3.02 3.02 0 0 0 2.12 2.14C4.5 17 12 17 12 17s7.5 0 9.38-.52a3.02 3.02 0 0 0 2.12-2.14A31.6 31.6 0 0 0 24 8.5a31.6 31.6 0 0 0-.5-5.84ZM9.6 12.14V4.86L15.84 8.5 9.6 12.14Z"
        />
      </svg>
      <span>↗</span>
    </span>
  );
}

/**
 * Adaptive hairline bar linking to the user's selected music services (2, 3, 4, or 5).
 * Layouts avoid orphan cells:
 * - 2: single 2-column row
 * - 3: single 3-column row
 * - 4: 2x2 grid (or 4-column bar on wider `md`/`lg` viewports)
 * - 5: 3-column top row + 2-column bottom row
 */
export function ExternalMusicLinks({
  query,
  mbid,
  services: servicesProp,
  size = "md",
  className = "",
}: ExternalMusicLinksProps) {
  const { services: contextServices } = useMusicServices();
  const activeServices = servicesProp ?? contextServices;
  const links = getArtistExternalLinks(query, { mbid });
  const itemClass = `flex items-center justify-center border-r border-b border-line text-center font-mono uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink ${SIZE_CLASSES[size]}`;

  const renderLink = (serviceId: MusicServiceId) => (
    <a
      key={serviceId}
      href={links[serviceId]}
      target="_blank"
      rel="noreferrer"
      className={itemClass}
    >
      {MUSIC_SERVICE_LABELS[serviceId]} ↗
    </a>
  );

  if (activeServices.length === 5) {
    return (
      <div className={`border-t border-l border-line ${className}`}>
        <div className="grid grid-cols-3">{activeServices.slice(0, 3).map(renderLink)}</div>
        <div className="grid grid-cols-2">{activeServices.slice(3, 5).map(renderLink)}</div>
      </div>
    );
  }

  const gridClass =
    activeServices.length === 2
      ? "grid-cols-2"
      : activeServices.length === 3
        ? "grid-cols-3"
        : activeServices.length === 4
          ? size === "sm"
            ? "grid-cols-2"
            : "grid-cols-2 sm:grid-cols-4"
          : "grid-cols-2";

  return (
    <div className={`grid border-t border-l border-line ${gridClass} ${className}`}>
      {activeServices.map(renderLink)}
    </div>
  );
}

interface AlbumMusicLinksProps {
  artistName: string;
  albumTitle: string;
  albumMbid?: string | null | undefined;
  services?: ReadonlyArray<MusicServiceId>;
}

function AlbumServiceShortLabel({ serviceId }: { serviceId: AlbumMusicServiceId }) {
  switch (serviceId) {
    case "appleMusic":
      return <AppleMusicShortLabel />;
    case "spotify":
      return <SpotifyShortLabel />;
    case "qobuz":
      return <QobuzShortLabel />;
    case "amazonMusic":
      return <AmazonMusicShortLabel />;
    case "youtube":
      return <YouTubeShortLabel />;
  }
}

/**
 * Adaptive compact link grid for album cards (1 to 5 album-capable services, zero orphan cells).
 */
export function AlbumMusicLinks({
  artistName,
  albumTitle,
  albumMbid,
  services: servicesProp,
}: AlbumMusicLinksProps) {
  const { services: contextServices } = useMusicServices();
  const activeAlbumServices = getAlbumServicesFromSelection(servicesProp ?? contextServices);

  if (activeAlbumServices.length === 0) {
    return null;
  }

  const albumLinks = getAlbumExternalLinks(artistName, albumTitle, { albumMbid });
  const renderAlbumLink = (serviceId: AlbumMusicServiceId) => (
    <a
      key={serviceId}
      href={albumLinks[serviceId]}
      target="_blank"
      rel="noreferrer"
      aria-label={MUSIC_SERVICE_LABELS[serviceId]}
      className="inline-flex items-center justify-center border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
    >
      <AlbumServiceShortLabel serviceId={serviceId} />
    </a>
  );

  if (activeAlbumServices.length === 5) {
    return (
      <div className="flex flex-col gap-1 font-mono text-[0.66rem] uppercase">
        <div className="grid grid-cols-3 gap-1">
          {activeAlbumServices.slice(0, 3).map(renderAlbumLink)}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {activeAlbumServices.slice(3, 5).map(renderAlbumLink)}
        </div>
      </div>
    );
  }

  const gridClass =
    activeAlbumServices.length === 1
      ? "grid-cols-1"
      : activeAlbumServices.length === 3
        ? "grid-cols-3"
        : "grid-cols-2";

  return (
    <div className={`grid gap-1 font-mono text-[0.66rem] uppercase ${gridClass}`}>
      {activeAlbumServices.map(renderAlbumLink)}
    </div>
  );
}
