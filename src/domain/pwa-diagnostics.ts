export interface ServiceWorkerDiagnostics {
  supported: boolean;
  registered: boolean;
  active: boolean;
  waiting: boolean;
  installing: boolean;
  controlled: boolean;
}

export interface StorageDiagnostics {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
}

export interface CacheClearResult {
  clearedCaches: number;
  clearedPreparationMarkers: number;
}

/**
 * Caches owned by the app. Shell caches (`kue-shell-*`) are kept when clearing
 * because they only hold the offline fallback page, icons and the manifest.
 */
const APP_CACHE_PREFIX = "kue-";
const SHELL_CACHE_PREFIX = "kue-shell-";
const OFFLINE_CACHE_STORAGE_PREFIXES = ["kue-offline-festival:", "kue-festival-mode:"];

const EMPTY_SERVICE_WORKER: ServiceWorkerDiagnostics = {
  supported: false,
  registered: false,
  active: false,
  waiting: false,
  installing: false,
  controlled: false,
};

const EMPTY_STORAGE: StorageDiagnostics = {
  supported: false,
  persisted: false,
  usageBytes: 0,
  quotaBytes: 0,
  usagePercent: 0,
};

export async function getServiceWorkerDiagnostics(): Promise<ServiceWorkerDiagnostics> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return EMPTY_SERVICE_WORKER;
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    return {
      supported: true,
      registered: Boolean(registration),
      active: Boolean(registration?.active),
      waiting: Boolean(registration?.waiting),
      installing: Boolean(registration?.installing),
      controlled: Boolean(navigator.serviceWorker.controller),
    };
  } catch {
    return { ...EMPTY_SERVICE_WORKER, supported: true };
  }
}

export async function getStorageDiagnostics(): Promise<StorageDiagnostics> {
  if (typeof navigator === "undefined" || typeof navigator.storage?.estimate !== "function") {
    return EMPTY_STORAGE;
  }

  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const usagePercent =
      quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10) : 0;
    let persisted = false;
    if (typeof navigator.storage.persisted === "function") {
      persisted = await navigator.storage.persisted().catch(() => false);
    }
    return { supported: true, persisted, usageBytes, quotaBytes, usagePercent };
  } catch {
    return { ...EMPTY_STORAGE, supported: true };
  }
}

/**
 * Deletes the offline page/RSC/media caches and the per-festival preparation
 * markers. Pending offline mutations (user ratings) and the session are kept
 * intact so clearing can never lose unsynced work or log the user out.
 */
export async function clearOfflineCaches(): Promise<CacheClearResult> {
  let clearedCaches = 0;
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      const targets = keys.filter(
        (key) => key.startsWith(APP_CACHE_PREFIX) && !key.startsWith(SHELL_CACHE_PREFIX),
      );
      const results = await Promise.all(targets.map((key) => caches.delete(key)));
      clearedCaches = results.filter(Boolean).length;
    }
  } catch {
    // Cache Storage can be unavailable in private/restricted contexts.
  }

  let clearedPreparationMarkers = 0;
  try {
    if (typeof localStorage !== "undefined") {
      const markerKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && OFFLINE_CACHE_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          markerKeys.push(key);
        }
      }
      for (const key of markerKeys) {
        localStorage.removeItem(key);
        clearedPreparationMarkers += 1;
      }
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }

  return { clearedCaches, clearedPreparationMarkers };
}

const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatStorageBytes(bytes: number, locale?: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return `0 ${SIZE_UNITS[0]}`;
  }
  const exponent = Math.min(SIZE_UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: exponent === 0 ? 0 : 1,
  }).format(value);
  return `${formatted} ${SIZE_UNITS[exponent]}`;
}
