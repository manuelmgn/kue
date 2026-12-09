"use client";

import type { SVGProps } from "react";

type PlatformIconProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "children">;

/**
 * Monochrome Apple silhouette SVG (`fill-current`) that adapts to theme and hover colors.
 */
export function AppleLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 14 17"
      className={`-mt-[0.12em] h-[0.95em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path d="M11.63 9.03c-.02-1.83 1.49-2.71 1.56-2.75-.85-1.25-2.18-1.41-2.65-1.43-1.12-.11-2.2.66-2.77.66-.57 0-1.46-.65-2.4-.63-1.23.02-2.37.72-3 1.82-1.28 2.22-.33 5.51.92 7.31.61.88 1.34 1.87 2.3 1.84.92-.04 1.27-.6 2.39-.6 1.11 0 1.43.6 2.4.58.99-.02 1.62-.9 2.22-1.78.7-1.02.99-2.01 1.01-2.06-.02-.01-1.95-.75-1.98-2.96ZM9.82 3.67c.51-.62.85-1.48.76-2.34-.73.03-1.62.49-2.14 1.1-.47.54-.88 1.42-.77 2.26.82.06 1.65-.42 2.15-1.02Z" />
    </svg>
  );
}

/**
 * Monochrome YouTube play-button SVG with an even-odd triangle cutout.
 */
export function YouTubeLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 17"
      className={`h-[0.95em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M23.5 2.66a3.02 3.02 0 0 0-2.12-2.14C19.5 0 12 0 12 0S4.5 0 2.62.52A3.02 3.02 0 0 0 .5 2.66 31.6 31.6 0 0 0 0 8.5a31.6 31.6 0 0 0 .5 5.84 3.02 3.02 0 0 0 2.12 2.14C4.5 17 12 17 12 17s7.5 0 9.38-.52a3.02 3.02 0 0 0 2.12-2.14A31.6 31.6 0 0 0 24 8.5a31.6 31.6 0 0 0-.5-5.84ZM9.6 12.14V4.86L15.84 8.5 9.6 12.14Z"
      />
    </svg>
  );
}

/**
 * Monochrome Spotify circular emblem SVG with bold, high-contrast even-odd
 * sound-wave cutouts tuned for legibility at compact badge sizes.
 */
export function SpotifyLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-[1.15em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0Zm5.51 17.31a.9.9 0 0 1-1.24.3c-3.39-2.07-7.66-2.54-12.69-1.39a.9.9 0 1 1-.4-1.75c5.5-1.26 10.22-.72 14.03 1.6a.9.9 0 0 1 .3 1.24Zm1.47-3.27a1.12 1.12 0 0 1-1.54.37c-3.88-2.38-9.79-3.07-14.38-1.68a1.12 1.12 0 1 1-.65-2.15c5.24-1.59 11.75-.82 16.2 1.92a1.12 1.12 0 0 1 .37 1.54Zm.13-3.41c-4.65-2.76-12.32-3.02-16.76-1.67a1.35 1.35 0 1 1-.78-2.58c5.1-1.55 13.57-1.25 18.92 1.93a1.35 1.35 0 0 1-1.38 2.32Z"
      />
    </svg>
  );
}

/**
 * Monochrome Qobuz vinyl-Q emblem SVG with a bold disc silhouette, center
 * spindle cutout, and integrated diagonal Q tail for small-size clarity.
 */
export function QobuzLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-[1.15em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M11.2 1a10.2 10.2 0 1 0 6.13 18.36l3.06 3.06a1.45 1.45 0 0 0 2.05-2.05l-3.06-3.06A10.2 10.2 0 0 0 11.2 1Zm0 4.2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm0 3.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Z"
      />
    </svg>
  );
}

/**
 * Monochrome Bandcamp parallelogram emblem SVG.
 */
export function BandcampLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 16"
      className={`h-[0.95em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path d="M0 15 6.7 1H24l-6.7 14H0Z" />
    </svg>
  );
}

/**
 * Monochrome Amazon Music smile-arrow emblem SVG.
 */
export function AmazonMusicLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 12"
      className={`h-[0.75em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path d="M16.2 7.8C13.6 9.8 9.9 10.8 6.6 10.8 3.9 10.8 1.5 9.8.2 8.2c-.2-.2 0-.5.2-.3 1.9 1.1 4.2 1.8 6.6 1.8 2.8 0 5.9-.9 8.4-2.5.4-.2.8.2.8.6Zm1.1-1.3c-.3-.4-2.2-.2-3-.1-.3 0-.3-.2-.1-.4 1.5-1 3.9-.7 4.2-.4.3.4-.1 2.8-1.5 3.9-.2.2-.4.1-.3-.2.3-.8 1-2.4.7-2.8Z" />
    </svg>
  );
}

/**
 * Compact cross-platform Apple logo + "M" badge label.
 */
export function AppleMusicShortLabel() {
  return (
    <span className="inline-flex items-center gap-0.5">
      <AppleLogoIcon />
      <span>M</span>
    </span>
  );
}

/**
 * Compact cross-platform YouTube logo badge label.
 */
export function YouTubeShortLabel() {
  return (
    <span className="inline-flex items-center">
      <YouTubeLogoIcon />
    </span>
  );
}

/**
 * Compact cross-platform Spotify logo badge label.
 */
export function SpotifyShortLabel() {
  return (
    <span className="inline-flex items-center">
      <SpotifyLogoIcon />
    </span>
  );
}

/**
 * Compact cross-platform Qobuz logo badge label.
 */
export function QobuzShortLabel() {
  return (
    <span className="inline-flex items-center">
      <QobuzLogoIcon />
    </span>
  );
}

/**
 * Compact cross-platform Bandcamp logo badge label.
 */
export function BandcampShortLabel() {
  return (
    <span className="inline-flex items-center">
      <BandcampLogoIcon />
    </span>
  );
}
