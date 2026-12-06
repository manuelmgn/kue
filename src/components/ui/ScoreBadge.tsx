"use client";

interface ScoreBadgeProps {
  /** Numeric rating from 1..5, or `null` when unrated. */
  rating: number | null;
  /** Optional custom label (defaults to `X/5` or `—`). */
  label?: string;
  /** Visual size preset. */
  size?: "xs" | "sm" | "md";
  /** Extra classes appended to the badge element. */
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ScoreBadgeProps["size"]>, string> = {
  xs: "px-1.5 py-0.5 text-[0.64rem]",
  sm: "px-2 py-0.5 text-[0.68rem]",
  md: "px-2 py-0.5 text-[0.74rem]",
};

/**
 * Hairline monospace badge highlighting high ratings (>= 4) in acid accent.
 */
export function ScoreBadge({ rating, label, size = "sm", className = "" }: ScoreBadgeProps) {
  const isMustSee = rating !== null && rating >= 4;
  const toneClass = isMustSee
    ? "border-acid bg-acid font-semibold text-acid-ink"
    : rating !== null
      ? "border-line text-ink"
      : "border-line text-ink-muted";

  const content = label ?? (rating !== null ? `${rating}/5` : "—");

  return (
    <span
      className={`inline-block shrink-0 border font-mono uppercase ${SIZE_CLASSES[size]} ${toneClass} ${className}`}
    >
      {content}
    </span>
  );
}
