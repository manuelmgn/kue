"use client";

import { getArtistExternalLinks } from "@/domain/external-links";

interface ExternalMusicLinksProps {
  /** Artist or joint performance name used to build external search links. */
  query: string;
  /** Optional MusicBrainz ID for resolving exact streaming artist pages. */
  mbid?: string | null | undefined;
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
 * Hairline bar linking to Apple Music, Spotify, Qobuz, YouTube, and YouTube Live.
 */
export function ExternalMusicLinks({
  query,
  mbid,
  size = "md",
  className = "",
}: ExternalMusicLinksProps) {
  const links = getArtistExternalLinks(query, { mbid });
  const itemClass = `flex items-center justify-center text-center font-mono uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink ${SIZE_CLASSES[size]}`;

  return (
    <div className={`border-t border-l border-line ${className}`}>
      <div className="grid grid-cols-3">
        <a
          href={links.appleMusic}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          Apple Music ↗
        </a>
        <a
          href={links.spotify}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          Spotify ↗
        </a>
        <a
          href={links.qobuz}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          Qobuz ↗
        </a>
      </div>
      <div className="grid grid-cols-2">
        <a
          href={links.youtube}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          YouTube ↗
        </a>
        <a
          href={links.youtubeLive}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          YouTube Live ↗
        </a>
      </div>
    </div>
  );
}
