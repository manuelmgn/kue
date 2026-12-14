"use client";

import Link, { type LinkProps, useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import type { AnchorHTMLAttributes, ReactNode } from "react";

const PREFETCH_COOLDOWN_MS = 30_000;
const recentIntentPrefetches = new Map<string, number>();

function LinkPendingBar() {
  const { pending } = useLinkStatus();
  if (!pending) {
    return null;
  }
  return <span aria-hidden="true" className="kue-link-pending-bar" />;
}

type AnchorRest = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps | "href">;

export interface IntentLinkProps extends AnchorRest, Omit<LinkProps, "href"> {
  href: string;
  children: ReactNode;
  showPendingBar?: boolean;
}

export function IntentLink({
  href,
  children,
  showPendingBar = false,
  prefetch = false,
  onPointerEnter,
  onFocus,
  onTouchStart,
  ...rest
}: IntentLinkProps) {
  const router = useRouter();

  const warmRoute = () => {
    if (prefetch || !href.startsWith("/")) {
      return;
    }
    const now = Date.now();
    const last = recentIntentPrefetches.get(href) ?? 0;
    if (now - last < PREFETCH_COOLDOWN_MS) {
      return;
    }
    if (recentIntentPrefetches.size > 200) {
      recentIntentPrefetches.clear();
    }
    recentIntentPrefetches.set(href, now);
    router.prefetch(href);
  };

  return (
    <Link
      href={href}
      prefetch={prefetch}
      onPointerEnter={(event) => {
        warmRoute();
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        warmRoute();
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        warmRoute();
        onTouchStart?.(event);
      }}
      {...rest}
    >
      {children}
      {showPendingBar ? <LinkPendingBar /> : null}
    </Link>
  );
}
