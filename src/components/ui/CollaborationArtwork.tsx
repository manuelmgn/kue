"use client";

import { Artwork } from "@/components/ui/Artwork";
import { toMediaApiUrl } from "@/domain/media-url";

export interface CollaborationArtistArtwork {
  id: string;
  name: string;
  imagePath: string | null;
}

interface CollaborationArtworkProps {
  artists: ReadonlyArray<CollaborationArtistArtwork>;
  /** Cap how many artist tiles to render (defaults to all artists). */
  maxItems?: number;
  /** Whether to render an outer hairline border around the mosaic. */
  bordered?: boolean;
  priority?: boolean;
  className?: string;
}

/**
 * Renders a 2- or 3-column hairline mosaic of artist portraits for joint performances.
 */
export function CollaborationArtwork({
  artists,
  maxItems,
  bordered = false,
  priority = false,
  className = "",
}: CollaborationArtworkProps) {
  const visibleArtists = maxItems !== undefined ? artists.slice(0, maxItems) : artists;
  const colsClass = visibleArtists.length === 2 ? "grid-cols-2" : "grid-cols-3";

  return (
    <div
      className={`grid gap-px bg-line ${colsClass} ${bordered ? "border border-line" : ""} ${className}`}
    >
      {visibleArtists.map((artist) => (
        <Artwork
          key={artist.id}
          src={toMediaApiUrl(artist.imagePath)}
          alt={artist.name}
          seedText={artist.name}
          variant="artist"
          priority={priority}
          className="aspect-[4/3] w-full"
        />
      ))}
    </div>
  );
}
