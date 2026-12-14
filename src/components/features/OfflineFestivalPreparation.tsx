"use client";

import { useEffect, useRef, useState } from "react";
import { festivalAgendaPath, festivalCartelPath, festivalHomePath } from "@/domain/festival-routes";
import { useI18n } from "@/i18n/context";

interface OfflineFestivalPreparationProps {
  brandSlug: string;
  year: number;
  variant?: "inline" | "menu";
  className?: string;
}

interface StoredPreparation {
  at: number;
  failed: number;
}

type PreparationState = "idle" | "preparing" | "error";

const STORAGE_PREFIX = "kue-offline-festival:v1:";

function storageKey(brandSlug: string, year: number): string {
  return `${STORAGE_PREFIX}${brandSlug}:${year}`;
}

function readStoredPreparation(brandSlug: string, year: number): StoredPreparation | null {
  try {
    const raw = localStorage.getItem(storageKey(brandSlug, year));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredPreparation>;
    if (typeof parsed.at !== "number") {
      return null;
    }
    return { at: parsed.at, failed: typeof parsed.failed === "number" ? parsed.failed : 0 };
  } catch {
    return null;
  }
}

function writeStoredPreparation(
  brandSlug: string,
  year: number,
  preparation: StoredPreparation,
): void {
  try {
    localStorage.setItem(storageKey(brandSlug, year), JSON.stringify(preparation));
  } catch {
    // Ignore storage quota errors; the cache itself is still prepared
  }
}

function collectVisibleImages(): string[] {
  if (typeof document === "undefined") {
    return [];
  }
  const origin = window.location.origin;
  const images = new Set<string>();
  for (const image of Array.from(document.images)) {
    const source = image.currentSrc || image.src;
    if (!source.startsWith(origin)) {
      continue;
    }
    if (!source.includes("/api/media/")) {
      continue;
    }
    images.add(source);
  }
  return Array.from(images).slice(0, 80);
}

export function OfflineFestivalPreparation({
  brandSlug,
  year,
  variant = "inline",
  className = "",
}: OfflineFestivalPreparationProps) {
  const { locale, dict } = useI18n();
  const [state, setState] = useState<PreparationState>("idle");
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [stored, setStored] = useState<StoredPreparation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const portRef = useRef<MessagePort | null>(null);

  useEffect(() => {
    setStored(readStoredPreparation(brandSlug, year));
    const syncOnline = () => setOffline(navigator.onLine === false);
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
      portRef.current?.close();
      portRef.current = null;
    };
  }, [brandSlug, year]);

  const lastDownloadLabel = stored
    ? dict.pwa.offlinePrepLast(
        new Intl.DateTimeFormat(locale, {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(stored.at)),
      )
    : null;

  const handlePrepare = async () => {
    if (state === "preparing") {
      return;
    }
    setErrorMessage(null);
    setProgress(null);

    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      setState("error");
      setErrorMessage(dict.pwa.offlinePrepUnsupported);
      return;
    }
    if (navigator.onLine === false) {
      setState("error");
      setErrorMessage(dict.pwa.offlinePrepError);
      return;
    }

    setState("preparing");
    portRef.current?.close();
    portRef.current = null;

    const target = { brandSlug, year };
    const urls = [festivalHomePath(target), festivalCartelPath(target), festivalAgendaPath(target)];
    const images = collectVisibleImages();

    try {
      const registration = await navigator.serviceWorker.ready;
      const worker = registration.active ?? navigator.serviceWorker.controller;
      if (!worker) {
        throw new Error("No active service worker");
      }

      const result = await new Promise<{ failed: number }>((resolve, reject) => {
        const channel = new MessageChannel();
        portRef.current = channel.port1;
        const timeout = window.setTimeout(() => {
          channel.port1.close();
          reject(new Error("Precache timeout"));
        }, 90_000);

        channel.port1.onmessage = (event: MessageEvent) => {
          const data = event.data as {
            type?: string;
            completed?: number;
            total?: number;
            failed?: number;
          } | null;
          if (!data) {
            return;
          }
          if (data.type === "KUE_PRECACHE_PROGRESS") {
            setProgress({
              completed: typeof data.completed === "number" ? data.completed : 0,
              total: typeof data.total === "number" ? data.total : 0,
            });
            return;
          }
          if (data.type === "KUE_PRECACHE_DONE") {
            window.clearTimeout(timeout);
            channel.port1.close();
            resolve({ failed: typeof data.failed === "number" ? data.failed : 0 });
          }
        };

        worker.postMessage(
          { type: "KUE_PRECACHE_FESTIVAL", festivalSlug: brandSlug, urls, images },
          [channel.port2],
        );
      });

      portRef.current = null;
      const preparation = { at: Date.now(), failed: result.failed };
      writeStoredPreparation(brandSlug, year, preparation);
      setStored(preparation);
      setState("idle");
      setProgress(null);
      if (result.failed > 0) {
        setErrorMessage(dict.pwa.offlinePrepPartial(result.failed));
      }
    } catch {
      (portRef.current as MessagePort | null)?.close();
      portRef.current = null;
      setState("error");
      setProgress(null);
      setErrorMessage(dict.pwa.offlinePrepError);
    }
  };

  const busy = state === "preparing";
  const progressLabel =
    progress && progress.total > 0
      ? dict.pwa.offlinePrepProgress(progress.completed, progress.total)
      : dict.pwa.offlinePrepPreparing;

  if (variant === "menu") {
    return (
      <div className={`flex flex-col gap-1.5 px-3.5 py-2.5 ${className}`}>
        <button
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={() => void handlePrepare()}
          className="w-full cursor-pointer border border-line bg-bg px-3 py-2 text-left font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? progressLabel : dict.pwa.offlinePrepAction}
        </button>
        {!busy && lastDownloadLabel ? (
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
            {lastDownloadLabel}
          </span>
        ) : null}
        {!busy && errorMessage ? (
          <span role="alert" className="font-mono text-[0.62rem] text-ink-muted">
            {errorMessage}
          </span>
        ) : null}
        {!busy && !errorMessage && !lastDownloadLabel && offline ? (
          <span className="font-mono text-[0.62rem] text-ink-muted">
            {dict.pwa.offlinePrepError}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-baseline gap-x-2 gap-y-1 ${className}`}>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handlePrepare()}
        className="cursor-pointer border border-line bg-bg px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated disabled:cursor-wait disabled:opacity-70"
      >
        {busy ? progressLabel : dict.pwa.offlinePrepAction}
      </button>
      {!busy && lastDownloadLabel ? (
        <span className="font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
          {lastDownloadLabel}
        </span>
      ) : null}
      {!busy && errorMessage ? (
        <span role="alert" className="font-mono text-[0.62rem] text-ink-muted">
          {errorMessage}
        </span>
      ) : null}
      {!busy && !errorMessage && !lastDownloadLabel && offline ? (
        <span className="font-mono text-[0.62rem] text-ink-muted">{dict.pwa.offlinePrepError}</span>
      ) : null}
    </div>
  );
}
