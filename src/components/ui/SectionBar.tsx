"use client";

import type { ReactNode, Ref } from "react";
import { IntentLink } from "@/components/ui/IntentLink";

interface SectionBarProps {
  id?: string | undefined;
  title: string;
  href?: string | undefined;
  right?: ReactNode;
  containerRef?: Ref<HTMLDivElement>;
  className?: string;
}

/**
 * Standard hairline section header bar used across Home, Festival Home, Social, and Profile views.
 * When `href` is provided, the title itself becomes an arrowed IntentLink.
 */
export function SectionBar({
  id,
  title,
  href,
  right,
  containerRef,
  className = "",
}: SectionBarProps) {
  return (
    <div
      ref={containerRef}
      className={`flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6 ${className}`}
    >
      <h2 id={id} className="min-w-0 truncate font-semibold text-ink">
        {href ? (
          <IntentLink
            href={href}
            className="inline-flex items-center gap-1.5 transition-colors hover:underline"
          >
            <span>{title}</span>
            <span aria-hidden="true">→</span>
          </IntentLink>
        ) : (
          title
        )}
      </h2>
      {right !== undefined && right !== null ? (
        <div className="shrink-0 text-ink-muted">{right}</div>
      ) : null}
    </div>
  );
}
