"use client";

import Link from "next/link";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { useI18n } from "@/i18n/context";

export function OfflineFallbackView() {
  const { dict } = useI18n();

  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md border border-line bg-surface p-6 sm:p-8">
        <div className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-ink-muted">
          KUE · OFFLINE
        </div>
        <h1 className="mt-2 font-display text-3xl font-extrabold uppercase leading-[0.95] tracking-[-0.03em] text-ink">
          {dict.pwa.offlinePageTitle}
        </h1>
        <p className="mt-3 font-serif text-[1.08rem] italic text-ink-muted">
          {dict.pwa.offlinePageDescription}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <HairlineButton size="sm" variant="acid" onClick={() => window.location.reload()}>
            {dict.pwa.offlineRetryAction}
          </HairlineButton>
          <Link
            href="/festival-mode"
            className="inline-flex border border-line bg-bg px-3.5 py-2 font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
          >
            {dict.pwa.offlineOpenScheduleAction}
          </Link>
          <Link
            href="/"
            className="inline-flex border border-line bg-bg px-3.5 py-2 font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
          >
            {dict.pwa.offlineGoHomeAction}
          </Link>
        </div>
      </div>
    </main>
  );
}
