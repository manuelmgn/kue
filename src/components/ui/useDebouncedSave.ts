"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type DebouncedSaveState = "idle" | "saving" | "saved" | "queued" | "error";

export type DebouncedSaveOutcome = "saved" | "queued" | "error";

interface UseDebouncedSaveOptions {
  /** Key that identifies the target record; changing it resets draft and pending timers. */
  resetKey: string | null;
  /** Latest persisted value for the current record. */
  initialValue: string;
  /** Persist callback returning the save outcome (`saved`, `queued`, or `error`). */
  onSave: (value: string) => Promise<DebouncedSaveOutcome>;
  /** Debounce delay in milliseconds (default: 700ms). */
  delayMs?: number;
}

/**
 * Manages a controlled text draft with debounced autosave, manual flush (e.g. on blur),
 * and stale-response protection across record switches and overlapping saves.
 */
export function useDebouncedSave({
  resetKey,
  initialValue,
  onSave,
  delayMs = 700,
}: UseDebouncedSaveOptions) {
  const [draft, setDraft] = useState(initialValue);
  const [saveState, setSaveState] = useState<DebouncedSaveState>("idle");

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef(initialValue);
  const activeKeyRef = useRef(resetKey);
  const prevResetKeyRef = useRef(resetKey);
  const onSaveRef = useRef(onSave);
  const saveSeqRef = useRef(0);

  useEffect(() => {
    activeKeyRef.current = resetKey;
  }, [resetKey]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Reset draft and status when switching to a different target record, or hydrate
  // cleanly if initialValue arrives asynchronously while the draft is still untouched.
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      saveSeqRef.current += 1;
      clearPendingTimer();
      setDraft(initialValue);
      lastSavedRef.current = initialValue;
      setSaveState("idle");
      return;
    }
    if (initialValue !== lastSavedRef.current && draft === lastSavedRef.current) {
      setDraft(initialValue);
      lastSavedRef.current = initialValue;
    }
  }, [resetKey, initialValue, draft, clearPendingTimer]);

  // Clear pending timers on unmount
  useEffect(() => clearPendingTimer, [clearPendingTimer]);

  const flush = useCallback(
    async (valueToSave?: string) => {
      clearPendingTimer();
      const targetKey = activeKeyRef.current;
      const nextValue = valueToSave ?? draft;
      if (!targetKey || nextValue === lastSavedRef.current) {
        return;
      }

      const saveSeq = ++saveSeqRef.current;
      setSaveState("saving");
      try {
        const outcome = await onSaveRef.current(nextValue);
        if (activeKeyRef.current !== targetKey || saveSeqRef.current !== saveSeq) {
          return;
        }
        if (outcome === "error") {
          setSaveState("error");
          return;
        }
        lastSavedRef.current = nextValue;
        setSaveState(outcome);
      } catch {
        if (activeKeyRef.current === targetKey && saveSeqRef.current === saveSeq) {
          setSaveState("error");
        }
      }
    },
    [clearPendingTimer, draft],
  );

  const handleChange = useCallback(
    (nextValue: string) => {
      setDraft(nextValue);
      setSaveState("idle");
      clearPendingTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flush(nextValue);
      }, delayMs);
    },
    [clearPendingTimer, delayMs, flush],
  );

  return {
    draft,
    saveState,
    handleChange,
    flush,
  };
}
