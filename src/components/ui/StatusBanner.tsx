"use client";

import type { ReactNode } from "react";

interface StatusBannerProps {
  children: ReactNode;
  variant?: "info" | "error" | "acid";
  role?: "status" | "alert";
  dismissLabel?: string;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_CLASSES: Record<NonNullable<StatusBannerProps["variant"]>, string> = {
  info: "border-line bg-surface text-ink-muted",
  error: "border-line-strong bg-surface text-ink",
  acid: "border-acid bg-acid/15 text-ink",
};

/**
 * Inline bordered feedback banner for status notices and recoverable errors.
 */
export function StatusBanner({
  children,
  variant = "info",
  role = variant === "error" ? "alert" : "status",
  dismissLabel = "×",
  onDismiss,
  className = "",
}: StatusBannerProps) {
  return (
    <div
      role={role}
      className={`flex items-center justify-between gap-3 border px-4 py-2.5 font-mono text-xs uppercase tracking-[0.06em] ${VARIANT_CLASSES[variant]} ${className}`}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="shrink-0 cursor-pointer border border-line px-2 py-0.5 text-[0.7rem] text-ink-muted transition-colors hover:border-ink hover:text-ink"
        >
          {dismissLabel}
        </button>
      ) : null}
    </div>
  );
}
