"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { setArtistRatingAction } from "@/actions/artist-actions";
import {
  setEntryPreRatingAction,
  setEntryStatusAction,
  updateEntryScheduleAction,
} from "@/actions/entry-actions";
import type { HomeEntryItemDTO, LineupEntryDTO } from "@/components/features/types";
import { type EntryScheduleSlot, parseEntrySlots } from "@/domain/entry-slots";
import { isOnline, queueEntryMutation } from "@/domain/offline-queue";
import { resolveStatusOnRating } from "@/domain/rating";
import type { ArtistStatus } from "@/domain/schemas";

export interface EntrySchedulePatch {
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots: EntryScheduleSlot[];
  liveRating: number | null;
  liveNotes: string;
}

type OptimisticAction =
  | { type: "rateArtist"; artistId: string; rating: number | null }
  | { type: "notesArtist"; artistId: string; notes: string }
  | {
      type: "rateEntry";
      entryId: string;
      preRating: number | null;
      status: ArtistStatus;
    }
  | { type: "rateEntryLive"; entryId: string; liveRating: number | null }
  | { type: "statusEntry"; entryId: string; status: ArtistStatus }
  | { type: "notesEntry"; entryId: string; preNotes: string }
  | {
      type: "entry";
      entryId: string;
      patch: EntrySchedulePatch;
    };

export function applyOptimisticEntryAction(
  entries: LineupEntryDTO[],
  action: OptimisticAction,
): LineupEntryDTO[] {
  if (action.type === "entry") {
    return entries.map((entry) =>
      entry.id === action.entryId ? { ...entry, ...action.patch } : entry,
    );
  }

  if (action.type === "rateEntry") {
    return entries.map((entry) =>
      entry.id === action.entryId
        ? { ...entry, preRating: action.preRating, status: action.status }
        : entry,
    );
  }

  if (action.type === "rateEntryLive") {
    return entries.map((entry) =>
      entry.id === action.entryId ? { ...entry, liveRating: action.liveRating } : entry,
    );
  }

  if (action.type === "statusEntry") {
    return entries.map((entry) =>
      entry.id === action.entryId ? { ...entry, status: action.status } : entry,
    );
  }

  if (action.type === "notesEntry") {
    return entries.map((entry) =>
      entry.id === action.entryId ? { ...entry, preNotes: action.preNotes } : entry,
    );
  }

  return entries.map((entry) => ({
    ...entry,
    artists: entry.artists.map((artist) => {
      if (artist.id !== action.artistId) {
        return artist;
      }
      if (action.type === "rateArtist") {
        return { ...artist, rating: action.rating };
      }
      return { ...artist, notes: action.notes };
    }),
  }));
}

export function homeEntryToLineupEntry(entry: HomeEntryItemDTO): LineupEntryDTO {
  return {
    id: entry.entryId,
    festivalId: entry.festivalId,
    billingName: entry.billingName,
    subtitle: entry.subtitle,
    day: entry.day,
    stage: entry.stage,
    setTime: entry.setTime,
    slots: parseEntrySlots(entry.slots, {
      day: entry.day,
      stage: entry.stage,
      setTime: entry.setTime,
    }),
    status: entry.status,
    preRating: entry.preRating,
    preNotes: entry.preNotes,
    liveRating: entry.liveRating,
    liveNotes: entry.liveNotes,
    ...(entry.isFestivalPast !== undefined ? { isFestivalPast: entry.isFestivalPast } : {}),
    artists: entry.artists,
  };
}

export function mergeHomeEntriesAsLineup(
  upNextEntries: HomeEntryItemDTO[],
  recentlyRatedEntries: HomeEntryItemDTO[],
): LineupEntryDTO[] {
  const seen = new Set<string>();
  const merged: LineupEntryDTO[] = [];
  for (const entry of [...upNextEntries, ...recentlyRatedEntries]) {
    if (seen.has(entry.entryId)) {
      continue;
    }
    seen.add(entry.entryId);
    merged.push(homeEntryToLineupEntry(entry));
  }
  return merged;
}

interface UseLineupEntryStateOptions {
  initialEntries: LineupEntryDTO[];
  initialOpenEntryId?: string | null;
  onOpenEntryChange?: (entryId: string | null) => void;
  onCloseAfterMutation?: () => void;
}

export function useLineupEntryState({
  initialEntries,
  initialOpenEntryId = null,
  onOpenEntryChange,
  onCloseAfterMutation,
}: UseLineupEntryStateOptions) {
  const [baseEntries, setBaseEntries] = useState<LineupEntryDTO[]>(initialEntries);
  const [optimisticEntries, addOptimistic] = useOptimistic(baseEntries, applyOptimisticEntryAction);
  const [, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [openEntryId, setOpenEntryIdState] = useState<string | null>(initialOpenEntryId);
  const [hasOpenedDrawer, setHasOpenedDrawer] = useState<boolean>(initialOpenEntryId !== null);
  const mutatedWhileOpenRef = useRef(false);
  const isOpenRef = useRef(initialOpenEntryId !== null);
  const onCloseAfterMutationRef = useRef(onCloseAfterMutation);

  useEffect(() => {
    onCloseAfterMutationRef.current = onCloseAfterMutation;
  }, [onCloseAfterMutation]);

  useEffect(() => {
    setBaseEntries(initialEntries);
  }, [initialEntries]);

  useEffect(() => {
    setOpenEntryIdState(initialOpenEntryId);
    isOpenRef.current = initialOpenEntryId !== null;
    if (initialOpenEntryId !== null) {
      setHasOpenedDrawer(true);
    }
  }, [initialOpenEntryId]);

  useEffect(() => {
    if (openEntryId !== null) {
      setHasOpenedDrawer(true);
    }
  }, [openEntryId]);

  const markMutated = () => {
    if (isOpenRef.current) {
      mutatedWhileOpenRef.current = true;
    } else {
      onCloseAfterMutationRef.current?.();
    }
  };

  const setOpenEntryId = (nextId: string | null) => {
    const wasOpen = isOpenRef.current;
    isOpenRef.current = nextId !== null;
    setOpenEntryIdState(nextId);
    onOpenEntryChange?.(nextId);
    if (nextId === null && wasOpen && mutatedWhileOpenRef.current) {
      mutatedWhileOpenRef.current = false;
      onCloseAfterMutationRef.current?.();
    } else if (nextId !== null) {
      mutatedWhileOpenRef.current = false;
    }
  };

  const handleRateArtist = (artistId: string, value: number | null) => {
    setActionError(null);
    startTransition(async () => {
      addOptimistic({ type: "rateArtist", artistId, rating: value });
      const res = await setArtistRatingAction({ artistId, rating: value });
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      markMutated();
      setBaseEntries((prev) =>
        applyOptimisticEntryAction(prev, {
          type: "rateArtist",
          artistId: res.data.id,
          rating: res.data.rating,
        }),
      );
    });
  };

  const handleNotesSaved = (artistId: string, notes: string) => {
    markMutated();
    setBaseEntries((prev) =>
      applyOptimisticEntryAction(prev, { type: "notesArtist", artistId, notes }),
    );
  };

  const handleRateEntry = (entryId: string, value: number | null) => {
    setActionError(null);
    startTransition(async () => {
      const current = optimisticEntries.find((entry) => entry.id === entryId);
      const nextStatus = resolveStatusOnRating(current?.status ?? "PENDING", value);
      addOptimistic({ type: "rateEntry", entryId, preRating: value, status: nextStatus });

      const applyLocally = () => {
        markMutated();
        setBaseEntries((prev) =>
          applyOptimisticEntryAction(prev, {
            type: "rateEntry",
            entryId,
            preRating: value,
            status: nextStatus,
          }),
        );
      };

      if (!isOnline()) {
        const queued = await queueEntryMutation({ entryId, preRating: value });
        if (queued) {
          applyLocally();
        } else {
          setActionError("No se pudo guardar la valoración sin conexión");
        }
        return;
      }

      let res: Awaited<ReturnType<typeof setEntryPreRatingAction>>;
      try {
        res = await setEntryPreRatingAction({ entryId, preRating: value });
      } catch {
        const queued = await queueEntryMutation({ entryId, preRating: value });
        if (queued) {
          applyLocally();
        } else {
          setActionError("No se pudo guardar la valoración sin conexión");
        }
        return;
      }
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      markMutated();
      setBaseEntries((prev) =>
        applyOptimisticEntryAction(prev, {
          type: "rateEntry",
          entryId: res.data.id,
          preRating: res.data.preRating,
          status: res.data.status,
        }),
      );
    });
  };

  const handleRateEntryLive = (entryId: string, value: number | null) => {
    setActionError(null);
    startTransition(async () => {
      addOptimistic({ type: "rateEntryLive", entryId, liveRating: value });

      const applyLocally = () => {
        markMutated();
        setBaseEntries((prev) =>
          applyOptimisticEntryAction(prev, {
            type: "rateEntryLive",
            entryId,
            liveRating: value,
          }),
        );
      };

      if (!isOnline()) {
        const queued = await queueEntryMutation({ entryId, liveRating: value });
        if (queued) {
          applyLocally();
        } else {
          setActionError("No se pudo guardar la valoración en directo sin conexión");
        }
        return;
      }

      let res: Awaited<ReturnType<typeof updateEntryScheduleAction>>;
      try {
        res = await updateEntryScheduleAction({ entryId, liveRating: value });
      } catch {
        const queued = await queueEntryMutation({ entryId, liveRating: value });
        if (queued) {
          applyLocally();
        } else {
          setActionError("No se pudo guardar la valoración en directo sin conexión");
        }
        return;
      }
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      markMutated();
      setBaseEntries((prev) =>
        applyOptimisticEntryAction(prev, {
          type: "rateEntryLive",
          entryId: res.data.id,
          liveRating: res.data.liveRating,
        }),
      );
    });
  };

  const handleStatusEntry = (entryId: string, nextStatus: ArtistStatus) => {
    setActionError(null);
    startTransition(async () => {
      addOptimistic({ type: "statusEntry", entryId, status: nextStatus });
      const res = await setEntryStatusAction({ entryId, status: nextStatus });
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      markMutated();
      setBaseEntries((prev) =>
        applyOptimisticEntryAction(prev, {
          type: "statusEntry",
          entryId: res.data.id,
          status: res.data.status,
        }),
      );
    });
  };

  const handlePreNotesSaved = (entryId: string, preNotes: string) => {
    markMutated();
    setBaseEntries((prev) =>
      applyOptimisticEntryAction(prev, { type: "notesEntry", entryId, preNotes }),
    );
  };

  const handleEntryUpdated = (entryId: string, patch: EntrySchedulePatch) => {
    markMutated();
    setBaseEntries((prev) => applyOptimisticEntryAction(prev, { type: "entry", entryId, patch }));
  };

  const openEntry = optimisticEntries.find((entry) => entry.id === openEntryId) ?? null;

  return {
    baseEntries,
    optimisticEntries,
    openEntryId,
    setOpenEntryId,
    openEntry,
    hasOpenedDrawer,
    actionError,
    setActionError,
    handleRateArtist,
    handleNotesSaved,
    handleRateEntry,
    handleRateEntryLive,
    handleStatusEntry,
    handlePreNotesSaved,
    handleEntryUpdated,
    drawerHandlers: {
      onRateArtist: handleRateArtist,
      onNotesSaved: handleNotesSaved,
      onRateEntry: handleRateEntry,
      onStatusEntry: handleStatusEntry,
      onPreNotesSaved: handlePreNotesSaved,
      onEntryUpdated: handleEntryUpdated,
    },
  };
}
