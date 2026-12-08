"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  countPendingMutations,
  flushOfflineQueue,
  OFFLINE_QUEUE_CHANGE_EVENT,
  OFFLINE_QUEUE_SYNCED_EVENT,
  subscribePendingQueue,
} from "@/domain/offline-queue";
import {
  type BeforeInstallPromptEvent,
  setDeferredInstallPrompt,
  syncAppBadge,
} from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const RESUME_REFRESH_INTERVAL_MS = 60 * 1000;

export function ServiceWorkerRegistrar() {
  const router = useRouter();
  const pathname = usePathname();
  const { dict } = useI18n();
  const [isOffline, setIsOffline] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncingPending, setSyncingPending] = useState(false);
  const lastUpdateCheckRef = useRef<number>(0);
  const lastResumeRefreshRef = useRef<number>(Date.now());

  // Track online/offline status for in-venue festival usage
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const syncOnline = () => setIsOffline(!navigator.onLine);
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  // Track pending offline mutations and replay them as soon as coverage returns
  useEffect(() => {
    let mounted = true;
    const refreshPending = () => {
      void countPendingMutations().then((count) => {
        if (mounted) {
          setPendingCount(count);
        }
      });
    };
    const syncPending = async () => {
      if (typeof navigator === "undefined" || navigator.onLine === false) {
        return;
      }
      const count = await countPendingMutations();
      if (count === 0) {
        return;
      }
      setSyncingPending(true);
      try {
        const result = await flushOfflineQueue();
        if (result.applied > 0) {
          router.refresh();
        }
      } finally {
        const remaining = await countPendingMutations();
        if (mounted) {
          setPendingCount(remaining);
          setSyncingPending(false);
        }
      }
    };

    refreshPending();
    void syncPending();
    const unsubscribe = subscribePendingQueue(refreshPending);
    const onQueueChange = () => refreshPending();
    const onQueueSynced = () => {
      refreshPending();
      router.refresh();
    };
    window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onQueueChange);
    window.addEventListener(OFFLINE_QUEUE_SYNCED_EVENT, onQueueSynced);
    window.addEventListener("online", syncPending);

    return () => {
      mounted = false;
      unsubscribe();
      window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onQueueChange);
      window.removeEventListener(OFFLINE_QUEUE_SYNCED_EVENT, onQueueSynced);
      window.removeEventListener("online", syncPending);
    };
  }, [router]);

  // Capture beforeinstallprompt early so Settings can trigger installation on demand
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  // Register Service Worker, listen for push navigation, and surface clean SW updates
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let registration: ServiceWorkerRegistration | null = null;
    let refreshing = false;
    // The first controllerchange happens when the just-installed worker claims this
    // page. Reloading there would wipe forms and in-flight navigation, so only reload
    // when an updated worker replaces an already-controlling one.
    let hadController = Boolean(navigator.serviceWorker.controller);

    const watchInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          setWaitingWorker(worker);
        }
      });
    };

    const register = () => {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          registration = reg;
          lastUpdateCheckRef.current = Date.now();
          if (reg.waiting && navigator.serviceWorker.controller) {
            setWaitingWorker(reg.waiting);
          }
          reg.addEventListener("updatefound", () => {
            watchInstalling(reg.installing);
          });
        })
        .catch(() => undefined);
    };

    const handleMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string; badgeCount?: number } | null;
      if (
        data?.type === "KUE_NAVIGATE" &&
        typeof data.url === "string" &&
        data.url.startsWith("/") &&
        !data.url.startsWith("//")
      ) {
        router.push(data.url);
        return;
      }
      if (data?.type === "KUE_PUSH_RECEIVED") {
        if (typeof data.badgeCount === "number") {
          syncAppBadge(data.badgeCount);
        }
        router.refresh();
        return;
      }
      if (data?.type === "KUE_OFFLINE_SYNCED") {
        void countPendingMutations().then(setPendingCount);
        router.refresh();
      }
    };

    const handleControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (navigator.onLine && now - lastResumeRefreshRef.current >= RESUME_REFRESH_INTERVAL_MS) {
        lastResumeRefreshRef.current = now;
        router.refresh();
      }
      if (registration && now - lastUpdateCheckRef.current >= UPDATE_CHECK_INTERVAL_MS) {
        lastUpdateCheckRef.current = now;
        void registration.update().catch(() => undefined);
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);
    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }

    return () => {
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("message", handleMessage);
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [router]);

  const handleApplyUpdate = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    waitingWorker.postMessage({ type: "KUE_SKIP_WAITING" });
  };

  const showOfflineBanner = isOffline && pathname !== "/offline";

  if (!showOfflineBanner && !waitingWorker && pendingCount === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-50 flex flex-col items-center gap-2 px-3 sm:bottom-4 sm:items-end sm:px-5">
      {showOfflineBanner ? (
        <div
          role="status"
          className="pointer-events-auto border border-line-strong bg-surface px-3.5 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink shadow-sm"
        >
          {dict.pwa.offlineBanner}
        </div>
      ) : null}

      {pendingCount > 0 ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex items-center gap-2 border border-line-strong bg-surface px-3.5 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink shadow-sm"
        >
          <span className="inline-block h-2 w-2 shrink-0 bg-acid" aria-hidden="true" />
          <span>
            {syncingPending ? dict.pwa.syncingChanges : dict.pwa.pendingChanges(pendingCount)}
          </span>
        </div>
      ) : null}

      {waitingWorker ? (
        <div
          role="status"
          className="pointer-events-auto flex items-center gap-3 border border-acid bg-bg px-3.5 py-2 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink shadow-sm"
        >
          <span>{dict.pwa.updateAvailableBanner}</span>
          <button
            type="button"
            disabled={updating}
            onClick={handleApplyUpdate}
            className="cursor-pointer bg-acid px-2.5 py-1 font-semibold text-acid-ink transition-opacity disabled:opacity-60"
          >
            {dict.pwa.updateReloadAction}
          </button>
        </div>
      ) : null}
    </div>
  );
}
