/**
 * Offline mutation queue backed by IndexedDB.
 *
 * While KUE is used inside a venue without coverage, entry ratings and notes are
 * stored locally and replayed against `/api/offline-sync` as soon as the device
 * recovers connectivity. Android/Chrome can also replay the queue from the
 * Service Worker through the Background Sync API; iOS falls back to the
 * foreground `online` event handled by `ServiceWorkerRegistrar`.
 */

export interface OfflineEntryMutation {
  entryId: string;
  preRating?: number | null;
  preNotes?: string;
  liveRating?: number | null;
  liveNotes?: string;
  updatedAt: number;
}

export interface OfflineSyncResult {
  applied: number;
  failed: number;
  offline: boolean;
}

export const OFFLINE_DB_NAME = "kue-offline";
export const OFFLINE_DB_VERSION = 1;
export const OFFLINE_STORE_NAME = "entry-mutations";
export const OFFLINE_SYNC_TAG = "kue-offline-sync";
export const OFFLINE_QUEUE_CHANGE_EVENT = "kue-offline-queue-change";
export const OFFLINE_QUEUE_SYNCED_EVENT = "kue-offline-queue-synced";

const listeners = new Set<() => void>();
let flushPromise: Promise<OfflineSyncResult> | null = null;

function canUseIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function notifyQueueChange(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener failures; queue state is best-effort UI
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
  }
}

function normalizeMutation(patch: OfflineEntryMutation): OfflineEntryMutation {
  const next: OfflineEntryMutation = {
    entryId: patch.entryId,
    updatedAt: patch.updatedAt,
  };
  if (patch.preRating !== undefined) next.preRating = patch.preRating;
  if (patch.preNotes !== undefined) next.preNotes = patch.preNotes;
  if (patch.liveRating !== undefined) next.liveRating = patch.liveRating;
  if (patch.liveNotes !== undefined) next.liveNotes = patch.liveNotes;
  return next;
}

/**
 * Coalesces a new offline patch over a previous queued mutation for the same
 * entry so the queue only keeps the latest value per field.
 */
export function mergeOfflineMutation(
  current: OfflineEntryMutation | undefined,
  patch: OfflineEntryMutation,
  now: number = Date.now(),
): OfflineEntryMutation {
  const base = current ? normalizeMutation(current) : { entryId: patch.entryId, updatedAt: now };
  const incoming = normalizeMutation(patch);
  const merged: OfflineEntryMutation = { ...base, entryId: patch.entryId, updatedAt: now };
  if (incoming.preRating !== undefined) merged.preRating = incoming.preRating;
  if (incoming.preNotes !== undefined) merged.preNotes = incoming.preNotes;
  if (incoming.liveRating !== undefined) merged.liveRating = incoming.liveRating;
  if (incoming.liveNotes !== undefined) merged.liveNotes = incoming.liveNotes;
  return merged;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!canUseIndexedDb()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: "entryId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isOnline(): boolean {
  return !isOffline();
}

export async function queueEntryMutation(
  patch: Omit<OfflineEntryMutation, "updatedAt">,
): Promise<boolean> {
  const db = await openDatabase();
  if (!db) {
    return false;
  }
  try {
    // Use a single readwrite transaction so concurrent edits on the same entry
    // cannot lose updates between get() and put().
    const transaction = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    const store = transaction.objectStore(OFFLINE_STORE_NAME);
    const current = await requestResult(store.get(patch.entryId));
    const merged = mergeOfflineMutation(current as OfflineEntryMutation | undefined, {
      ...patch,
      updatedAt: Date.now(),
    });
    store.put(merged);
    await waitForTransaction(transaction);
    notifyQueueChange();
    void requestBackgroundSync();
    return true;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

export async function listPendingMutations(): Promise<OfflineEntryMutation[]> {
  const db = await openDatabase();
  if (!db) {
    return [];
  }
  try {
    const transaction = db.transaction(OFFLINE_STORE_NAME, "readonly");
    const rows = await requestResult(transaction.objectStore(OFFLINE_STORE_NAME).getAll());
    return (rows as OfflineEntryMutation[]).sort((a, b) => a.updatedAt - b.updatedAt);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function countPendingMutations(): Promise<number> {
  const db = await openDatabase();
  if (!db) {
    return 0;
  }
  try {
    const transaction = db.transaction(OFFLINE_STORE_NAME, "readonly");
    return await requestResult(transaction.objectStore(OFFLINE_STORE_NAME).count());
  } catch {
    return 0;
  } finally {
    db.close();
  }
}

export interface OfflineSyncReconciliation {
  removableTimestamps: Map<string, number>;
  appliedCount: number;
  permanentFailedCount: number;
  retryableFailedCount: number;
}

/**
 * Computes which queued entries are safe to remove after `/api/offline-sync` responds.
 * - `applied` entries and permanent (`retryable === false`) failures are marked removable
 *   with the `updatedAt` timestamp that was actually sent, so newer in-flight edits are kept.
 * - Transient server errors (`retryable !== false`) are preserved in IndexedDB for retry.
 */
export function resolveOfflineSyncReconciliation(
  sent: OfflineEntryMutation[],
  payload: { applied?: unknown; failed?: unknown },
): OfflineSyncReconciliation {
  const sentByEntryId = new Map(sent.map((item) => [item.entryId, item.updatedAt]));
  const removableTimestamps = new Map<string, number>();

  const applied = Array.isArray(payload.applied)
    ? payload.applied.filter((id): id is string => typeof id === "string")
    : [];
  for (const entryId of applied) {
    const sentAt = sentByEntryId.get(entryId);
    if (sentAt !== undefined) {
      removableTimestamps.set(entryId, sentAt);
    }
  }

  let permanentFailedCount = 0;
  let retryableFailedCount = 0;
  const failedItems = Array.isArray(payload.failed)
    ? (payload.failed as Array<{ entryId?: unknown; retryable?: unknown }>)
    : [];
  for (const item of failedItems) {
    if (!item || typeof item.entryId !== "string") {
      continue;
    }
    if (item.retryable === false) {
      permanentFailedCount += 1;
      const sentAt = sentByEntryId.get(item.entryId);
      if (sentAt !== undefined) {
        removableTimestamps.set(item.entryId, sentAt);
      }
    } else {
      retryableFailedCount += 1;
    }
  }

  return {
    removableTimestamps,
    appliedCount: applied.length,
    permanentFailedCount,
    retryableFailedCount,
  };
}

export async function removePendingMutations(
  entryIds: string[],
  expectedUpdatedAt?: Map<string, number>,
): Promise<void> {
  if (entryIds.length === 0) {
    return;
  }
  const db = await openDatabase();
  if (!db) {
    return;
  }
  try {
    const transaction = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    const store = transaction.objectStore(OFFLINE_STORE_NAME);
    for (const entryId of entryIds) {
      const maxUpdatedAt = expectedUpdatedAt?.get(entryId);
      if (maxUpdatedAt === undefined) {
        store.delete(entryId);
        continue;
      }
      const existing = (await requestResult(store.get(entryId))) as
        | OfflineEntryMutation
        | undefined;
      if (existing && existing.updatedAt <= maxUpdatedAt) {
        store.delete(entryId);
      }
    }
    await waitForTransaction(transaction);
    notifyQueueChange();
  } catch {
    // Keep queued mutations for a later retry
  } finally {
    db.close();
  }
}

export async function clearPendingMutations(): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    return;
  }
  try {
    const transaction = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    transaction.objectStore(OFFLINE_STORE_NAME).clear();
    await waitForTransaction(transaction);
    notifyQueueChange();
  } catch {
    // Ignore clear failures
  } finally {
    db.close();
  }
}

export function subscribePendingQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function requestBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const syncRegistration = registration as
      | (ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        })
      | undefined;
    await syncRegistration?.sync?.register(OFFLINE_SYNC_TAG);
  } catch {
    // Background Sync is unavailable (iOS/Safari); the online event covers it
  }
}

export function flushOfflineQueue(): Promise<OfflineSyncResult> {
  if (flushPromise) {
    return flushPromise;
  }

  flushPromise = (async (): Promise<OfflineSyncResult> => {
    const pending = await listPendingMutations();
    if (pending.length === 0) {
      return { applied: 0, failed: 0, offline: false };
    }
    if (isOffline()) {
      return { applied: 0, failed: pending.length, offline: true };
    }

    try {
      const response = await fetch("/api/offline-sync", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mutations: pending }),
      });
      if (!response.ok) {
        return { applied: 0, failed: pending.length, offline: response.status >= 500 };
      }
      const payload = (await response.json()) as {
        applied?: unknown;
        failed?: unknown;
      };
      const reconciled = resolveOfflineSyncReconciliation(pending, payload);
      await removePendingMutations(
        Array.from(reconciled.removableTimestamps.keys()),
        reconciled.removableTimestamps,
      );
      if (reconciled.appliedCount > 0 && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(OFFLINE_QUEUE_SYNCED_EVENT, {
            detail: { applied: reconciled.appliedCount },
          }),
        );
      }
      return {
        applied: reconciled.appliedCount,
        failed: reconciled.permanentFailedCount + reconciled.retryableFailedCount,
        offline: false,
      };
    } catch {
      return { applied: 0, failed: pending.length, offline: true };
    }
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
}
