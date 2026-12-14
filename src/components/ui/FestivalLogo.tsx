"use client";

import { toMediaApiUrl } from "@/domain/media-url";

interface FestivalLogoProps {
  logoPath: string | null | undefined;
  name?: string | null | undefined;
  alt?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<FestivalLogoProps["size"]>, string> = {
  sm: "h-9 w-9 p-1",
  md: "h-10 w-10 p-1",
  lg: "h-14 w-14 p-1.5 sm:h-18 sm:w-18",
};

const INITIAL_TEXT_CLASSES: Record<NonNullable<FestivalLogoProps["size"]>, string> = {
  sm: "text-[1.05rem]",
  md: "text-[1.2rem]",
  lg: "text-[1.75rem] sm:text-[2.3rem]",
};

/**
 * Picks a single uppercase initial for a festival fallback badge:
 * first letter of the first word, except when the first word is "Festival",
 * in which case it uses the first letter of the second word.
 */
export function getFestivalLogoInitial(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return "F";
  }
  const firstWord = words[0] ?? "";
  const chosenWord =
    firstWord.toLocaleLowerCase() === "festival" && words[1] ? words[1] : firstWord;
  const cleaned = chosenWord.replace(/^[^\p{L}\p{N}]+/u, "") || chosenWord;
  const firstChar = Array.from(cleaned)[0];
  return firstChar ? firstChar.toLocaleUpperCase() : "F";
}

/**
 * Renders a festival logo thumbnail with consistent hairline framing and object-contain sizing.
 * Falls back to a single-letter display monogram when `logoPath` is absent or invalid.
 */
export function FestivalLogo({
  logoPath,
  name,
  alt = "",
  size = "md",
  className = "",
}: FestivalLogoProps) {
  const src = toMediaApiUrl(logoPath);
  if (!src) {
    const initial = getFestivalLogoInitial(name ?? alt);
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 select-none items-center justify-center border border-line bg-bg font-display font-extrabold uppercase leading-none tracking-[-0.04em] text-ink ${SIZE_CLASSES[size]} ${INITIAL_TEXT_CLASSES[size]} ${className}`}
      >
        <span>{initial}</span>
      </div>
    );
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
