"use client";

import { getArtistExternalLinks } from "@/domain/external-links";

export {
  AppleLogoIcon,
  AppleMusicShortLabel,
  SpotifyLogoIcon,
  SpotifyShortLabel,
  YouTubeLogoIcon,
  YouTubeShortLabel,
} from "@/components/ui/MusicPlatformIcons";

interface ExternalMusicLinksProps {
  /** Artist or joint performance name used to build external search links. */
  query: string;
  /** Compact variant for dense artist cards vs standard bar. */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ExternalMusicLinksProps["size"]>, string> = {
  sm: "px-1 py-2 text-[0.62rem]",
  md: "px-2 py-2.5 text-[0.66rem]",
  lg: "px-2 py-3 text-[0.68rem]",
};

/**
 * Three-column hairline bar linking to Apple Music, YouTube, and YouTube Live.
 */
export function ExternalMusicLinks({
  query,
  size = "md",
  className = "",
}: ExternalMusicLinksProps) {
  const links = getArtistExternalLinks(query);
  const itemClass = `flex items-center justify-center text-center font-mono uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink ${SIZE_CLASSES[size]}`;

  return (
    <div className={`grid grid-cols-3 border border-line ${className}`}>
      <a
        href={links.appleMusic}
        target="_blank"
        rel="noreferrer"
        className={`${itemClass} border-r border-line`}
      >
        Apple Music ↗
      </a>
      <a
        href={links.youtube}
        target="_blank"
        rel="noreferrer"
        className={`${itemClass} border-r border-line`}
      >
        YouTube ↗
      </a>
      <a href={links.youtubeLive} target="_blank" rel="noreferrer" className={itemClass}>
        YouTube Live ↗
      </a>
    </div>
  );
}
