"use client";

import { toMediaApiUrl } from "@/domain/media-url";

interface FestivalLogoProps {
  logoPath: string | null | undefined;
  alt?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<FestivalLogoProps["size"]>, string> = {
  sm: "h-9 w-9 p-1",
  md: "h-10 w-10 p-1",
  lg: "h-14 w-14 p-1.5 sm:h-18 sm:w-18",
};

/**
 * Renders a festival logo thumbnail with consistent hairline framing and object-contain sizing.
 * Returns null if `logoPath` is absent or cannot be converted to a safe media URL.
 */
export function FestivalLogo({
  logoPath,
  alt = "",
  size = "md",
  className = "",
}: FestivalLogoProps) {
  const src = toMediaApiUrl(logoPath);
  if (!src) {
    return null;
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center border border-line bg-bg ${SIZE_CLASSES[size]} ${className}`}
    >
      {/* biome-ignore lint/performance/noImgElement: dynamic local/blob media route */}
      <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
    </div>
  );
}
