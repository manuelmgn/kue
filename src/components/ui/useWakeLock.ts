"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type WakeLockStatus = "idle" | "active" | "unsupported" | "denied";

export const WAKE_LOCK_STORAGE_KEY = "kue-wakelock:v1";

export function isWakeLockSupported(): boolean {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

export function readWakeLockPreference(): boolean {
  try {
    return localStorage.getItem(WAKE_LOCK_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

export function writeWakeLockPreference(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(WAKE_LOCK_STORAGE_KEY, "on");
    } else {
      localStorage.removeItem(WAKE_LOCK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

/**
 * Keeps the screen awake while `enabled` is true. Browsers drop the sentinel
 * automatically when the page is hidden, so the lock is re-acquired whenever
 * the tab becomes visible again.
 */
export function useWakeLock(enabled: boolean): { status: WakeLockStatus } {
  const [status, setStatus] = useState<WakeLockStatus>("idle");
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const enabledRef = useRef(enabled);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const release = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    if (sentinel && !sentinel.released) {
      await sentinel.release().catch(() => undefined);
    }
  }, []);

  const acquire = useCallback(async () => {
    if (!enabledRef.current) {
      return;
    }
    if (!isWakeLockSupported()) {
      setStatus("unsupported");
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    if (sentinelRef.current && !sentinelRef.current.released) {
      setStatus("active");
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!enabledRef.current) {
        await sentinel.release().catch(() => undefined);
        return;
      }
      sentinelRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          if (enabledRef.current && document.visibilityState === "visible") {
            setStatus("idle");
          }
        }
      });
      setStatus("active");
    } catch {
      if (enabledRef.current) {
        setStatus("denied");
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      void release();
      setStatus("idle");
      return;
    }

    void acquire();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void release();
    };
  }, [enabled, acquire, release]);

  return { status };
}
