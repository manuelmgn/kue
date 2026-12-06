"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { isStandalonePwa } from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

const PULL_THRESHOLD = 70;
const MAX_PULL = 112;
const REFRESH_MIN_DURATION = 700;

interface PullToRefreshProps {
  enabled: boolean;
  children: ReactNode;
}

/**
 * Standalone-only pull-to-refresh. `overscroll-behavior: none` disables the
 * native browser gesture in installed PWAs, so we implement a controlled one
 * that only triggers when the page is already scrolled to the very top and
 * the drag is clearly vertical. It never intercepts horizontal scrollers or
 * open dialogs/drawers.
 */
export function PullToRefresh({ enabled, children }: PullToRefreshProps) {
  const router = useRouter();
  const { dict } = useI18n();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRef = useRef(0);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const refreshingRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);

  const updatePull = useCallback((next: number) => {
    pullRef.current = next;
    setPull(next);
  }, []);

  const triggerRefresh = useCallback(() => {
    if (refreshingRef.current) {
      return;
    }
    refreshingRef.current = true;
    setRefreshing(true);
    updatePull(PULL_THRESHOLD);
    router.refresh();
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      refreshingRef.current = false;
      setRefreshing(false);
      updatePull(0);
    }, REFRESH_MIN_DURATION);
  }, [router, updatePull]);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!enabled || !isStandalonePwa()) {
      return;
    }

    const canStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || refreshingRef.current) {
        return false;
      }
      if (window.scrollY > 0) {
        return false;
      }
      if (document.querySelector("dialog[open]")) {
        return false;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("textarea, select, [data-no-pull-refresh]")) {
        return false;
      }
      // Do not hijack gestures starting inside a scrolled nested container.
      let node = target;
      while (node && node !== document.documentElement) {
        if (node.scrollTop > 0) {
          return false;
        }
        node = node.parentElement;
      }
      return true;
    };

    const onTouchStart = (event: TouchEvent) => {
      if (!canStart(event)) {
        startRef.current = null;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        startRef.current = null;
        return;
      }
      startRef.current = { x: touch.clientX, y: touch.clientY };
    };

    const onTouchMove = (event: TouchEvent) => {
      const start = startRef.current;
      if (!start || event.touches.length !== 1) {
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        return;
      }
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;

      if (deltaY <= 0) {
        startRef.current = null;
        updatePull(0);
        return;
      }
      // Let horizontal swipes and scrollers win and cancel the pull gesture.
      if (Math.abs(deltaX) > deltaY) {
        if (Math.abs(deltaX) > 10) {
          startRef.current = null;
          updatePull(0);
        }
        return;
      }
      if (window.scrollY > 0) {
        startRef.current = null;
        updatePull(0);
        return;
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      updatePull(Math.min(MAX_PULL, deltaY * 0.7));
    };

    const endPull = () => {
      if (!startRef.current) {
        return;
      }
      startRef.current = null;
      if (refreshingRef.current) {
        return;
      }
      if (pullRef.current >= PULL_THRESHOLD) {
        triggerRefresh();
      } else {
        updatePull(0);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", endPull);
    window.addEventListener("touchcancel", endPull);

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", endPull);
      window.removeEventListener("touchcancel", endPull);
      updatePull(0);
    };
  }, [enabled, triggerRefresh, updatePull]);

  const active = enabled && (pull > 0 || refreshing);
  const progress = Math.min(1, pull / PULL_THRESHOLD);
  const label = refreshing
    ? dict.pwa.refreshingAction
    : pull >= PULL_THRESHOLD
      ? dict.pwa.pullToRefreshRelease
      : dict.pwa.pullToRefreshHint;

  return (
    <>
      {enabled ? (
        <div
          aria-hidden={!active}
          role="status"
          aria-live="polite"
          data-pull-refresh-indicator
          className="pointer-events-none fixed inset-x-0 z-40 flex justify-center transition-opacity duration-150 motion-reduce:transition-none"
          style={{
            top: "var(--kue-sticky-top)",
            transform: `translateY(${Math.max(-40, pull - 52)}px)`,
            opacity: active ? 1 : 0,
          }}
        >
          <div className="flex flex-col items-center gap-1">
            <span
              className={`flex h-8 w-8 items-center justify-center border border-line-strong bg-surface font-mono text-[0.85rem] text-ink shadow-sm ${
                refreshing ? "animate-spin" : ""
              }`}
              style={
                refreshing ? undefined : { transform: `rotate(${Math.round(progress * 180)}deg)` }
              }
            >
              {refreshing ? "↻" : "↓"}
            </span>
            <span className="bg-bg px-1.5 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.06em] text-ink-muted">
              {label}
            </span>
          </div>
        </div>
      ) : null}
      {children}
    </>
  );
}
