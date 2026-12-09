"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { countPendingMutations, subscribePendingQueue } from "@/domain/offline-queue";
import {
  clearOfflineCaches,
  formatStorageBytes,
  getServiceWorkerDiagnostics,
  getStorageDiagnostics,
  type ServiceWorkerDiagnostics,
  type StorageDiagnostics,
} from "@/domain/pwa-diagnostics";
import { useI18n } from "@/i18n/context";

type ClearNotice = "cleared" | "error" | null;

export function PwaDiagnosticsSettings() {
  const { dict, locale } = useI18n();
  const mountedRef = useRef(true);
  const [serviceWorker, setServiceWorker] = useState<ServiceWorkerDiagnostics | null>(null);
  const [storage, setStorage] = useState<StorageDiagnostics | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<ClearNotice>(null);

  const refreshDiagnostics = useCallback(async () => {
    const [swResult, storageResult, pending] = await Promise.all([
      getServiceWorkerDiagnostics(),
      getStorageDiagnostics(),
      countPendingMutations().catch(() => 0),
    ]);
    if (!mountedRef.current) {
      return;
    }
    setServiceWorker(swResult);
    setStorage(storageResult);
    setPendingCount(pending);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshDiagnostics();
    const onVisibilityChange = () => {
      if (!document.hidden) {
        void refreshDiagnostics();
      }
    };
    const onRefresh = () => {
      void refreshDiagnostics();
    };
    const unsubscribeQueue = subscribePendingQueue(onRefresh);
    const serviceWorkerContainer =
      typeof navigator !== "undefined" && "serviceWorker" in navigator
        ? navigator.serviceWorker
        : null;
    serviceWorkerContainer?.addEventListener?.("controllerchange", onRefresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      mountedRef.current = false;
      unsubscribeQueue();
      serviceWorkerContainer?.removeEventListener?.("controllerchange", onRefresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshDiagnostics]);

  const handleClear = async () => {
    if (clearing) {
      return;
    }
    setClearing(true);
    setNotice(null);
    try {
      await clearOfflineCaches();
      if (!mountedRef.current) {
        return;
      }
      setConfirming(false);
      setNotice("cleared");
      await refreshDiagnostics();
    } catch {
      if (mountedRef.current) {
        setNotice("error");
      }
    } finally {
      if (mountedRef.current) {
        setClearing(false);
      }
    }
  };

  const serviceWorkerStatus = !serviceWorker
    ? dict.pwa.cacheSwChecking
    : !serviceWorker.supported
      ? dict.pwa.cacheSwUnsupported
      : serviceWorker.waiting
        ? dict.pwa.cacheSwWaiting
        : serviceWorker.active
          ? dict.pwa.cacheSwActive
          : serviceWorker.installing
            ? dict.pwa.cacheSwInstalling
            : serviceWorker.registered
              ? dict.pwa.cacheSwRegistered
              : dict.pwa.cacheSwInactive;

  const storageStatus = !storage
    ? dict.pwa.cacheStorageLoading
    : !storage.supported
      ? dict.pwa.cacheStorageUnsupported
      : dict.pwa.cacheStorageUsage(
          formatStorageBytes(storage.usageBytes, locale),
          formatStorageBytes(storage.quotaBytes, locale),
          storage.usagePercent,
        );

  return (
    <section
      id="pwa-cache"
      aria-labelledby="settings-pwa-cache-heading"
      className="flex flex-col gap-4 border-t border-line pt-8"
    >
      <div>
        <h2
          id="settings-pwa-cache-heading"
          className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink"
        >
          {dict.pwa.cacheSectionTitle}
        </h2>
        <p className="mt-1 font-serif text-[1.08rem] text-ink-muted">
          {dict.pwa.cacheSectionDescription}
        </p>
      </div>

      <div className="border border-line bg-surface">
        <dl className="divide-y divide-line">
          <div className="flex items-baseline justify-between gap-4 px-4 py-3 sm:px-5">
            <dt className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
              {dict.pwa.cacheSwLabel}
            </dt>
            <dd className="text-right font-mono text-xs text-ink">{serviceWorkerStatus}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-4 py-3 sm:px-5">
            <dt className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
              {dict.pwa.cacheStorageLabel}
            </dt>
            <dd className="text-right font-mono text-xs text-ink">{storageStatus}</dd>
          </div>
          {pendingCount > 0 ? (
            <div className="flex items-baseline justify-between gap-4 px-4 py-3 sm:px-5">
              <dt className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
                {dict.pwa.cachePendingLabel}
              </dt>
              <dd className="text-right font-mono text-xs text-ink">
                {dict.pwa.cachePendingValue(pendingCount)}
              </dd>
            </div>
          ) : null}
        </dl>

        <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="font-mono text-[0.66rem] uppercase tracking-[0.05em] text-ink-muted">
            {confirming ? dict.pwa.cacheClearConfirm : dict.pwa.cacheClearHint}
          </p>
          {confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <HairlineButton
                size="sm"
                variant="inverted"
                disabled={clearing}
                onClick={() => void handleClear()}
              >
                {clearing ? dict.pwa.cacheClearingAction : dict.pwa.cacheClearConfirmAction}
              </HairlineButton>
              <HairlineButton size="sm" disabled={clearing} onClick={() => setConfirming(false)}>
                {dict.pwa.cacheClearCancelAction}
              </HairlineButton>
            </div>
          ) : (
            <HairlineButton size="sm" onClick={() => setConfirming(true)}>
              {dict.pwa.cacheClearAction}
            </HairlineButton>
          )}
        </div>
      </div>

      {notice ? (
        <p
          role="status"
          className="border border-line bg-surface px-4 py-2.5 font-mono text-xs text-ink"
        >
          {notice === "cleared" ? dict.pwa.cacheClearedNotice : dict.pwa.cacheClearErrorNotice}
        </p>
      ) : null}
    </section>
  );
}
