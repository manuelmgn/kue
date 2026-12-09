"use client";

import { useMusicServices } from "@/components/features/MusicServicesContext";
import {
  AmazonMusicLogoIcon,
  AppleLogoIcon,
  QobuzLogoIcon,
  SpotifyLogoIcon,
  YouTubeLogoIcon,
} from "@/components/ui/MusicPlatformIcons";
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
      <AppleLogoIcon />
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
      <SpotifyLogoIcon className="h-[0.95em]" />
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
      <QobuzLogoIcon className="h-[0.95em]" />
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
      <AmazonMusicLogoIcon />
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
      <YouTubeLogoIcon />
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
