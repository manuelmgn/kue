"use client";

import { getArtistExternalLinks } from "@/domain/external-links";

export {
  AppleLogoIcon,
  AppleMusicShortLabel,
  BandcampLogoIcon,
  BandcampShortLabel,
  QobuzLogoIcon,
  QobuzShortLabel,
  SpotifyLogoIcon,
  SpotifyShortLabel,
  YouTubeLogoIcon,
  YouTubeShortLabel,
} from "@/components/ui/MusicPlatformIcons";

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
          Apple Music
        </a>
        <a
          href={links.spotify}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          Spotify
        </a>
        <a
          href={links.qobuz}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          Qobuz
        </a>
      </div>
      <div className="grid grid-cols-2">
        <a
          href={links.youtube}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          YouTube
        </a>
        <a
          href={links.youtubeLive}
          target="_blank"
          rel="noreferrer"
          className={`${itemClass} border-r border-b border-line`}
        >
          YouTube Live
        </a>
      </div>
    </div>
  );
}
