"use client";

import type { ReactNode } from "react";

interface SectionHeaderProps {
  title: ReactNode;
  id?: string;
  action?: ReactNode;
  className?: string;
}

/**
 * Standard uppercase monospace section header bar used across KUE views.
 */
export function SectionHeader({ title, id, action, className = "" }: SectionHeaderProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6 ${className}`}
    >
      <h2 id={id} className="font-semibold text-ink">
        {title}
      </h2>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
