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
 * Monochrome Spotify circular emblem SVG with even-odd sound-wave cutouts.
 */
export function SpotifyLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-[1.05em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path d="M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0Zm5.5 17.31a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 0 1-.33-1.46c4.58-1.05 8.5-.6 11.66 1.34a.75.75 0 0 1 .25 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.99-8.15-2.56-11.97-1.4a.94.94 0 1 1-.54-1.79c4.36-1.32 9.79-.68 13.49 1.59a.94.94 0 0 1 .31 1.29Zm.13-3.4c-3.87-2.3-10.26-2.51-13.96-1.39a1.12 1.12 0 1 1-.65-2.15c4.25-1.29 11.31-1.04 15.76 1.6a1.12 1.12 0 0 1-1.15 1.94Z" />
    </svg>
  );
}

/**
 * Monochrome Qobuz vinyl-Q emblem SVG with an even-odd center cutout.
 */
export function QobuzLogoIcon({ className = "", ...props }: PlatformIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-[1.05em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M11.5 1a10.5 10.5 0 1 0 5.65 19.35l2.7 2.7a1.25 1.25 0 0 0 1.77-1.77l-2.7-2.7A10.5 10.5 0 0 0 11.5 1Zm0 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 4.25a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5Z"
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
      viewBox="0 0 24 17"
      className={`h-[0.95em] w-auto shrink-0 fill-current ${className}`}
      {...props}
    >
      <path d="M0 15.5 6.8 1.5H24l-6.8 14H0Z" />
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
