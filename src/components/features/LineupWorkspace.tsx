"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { setArtistRatingAction } from "@/actions/artist-actions";
import { setEntryPreRatingAction, setEntryStatusAction } from "@/actions/entry-actions";
import { addEditionToMyFestivalsAction } from "@/actions/festival-actions";
import { FestivalHeaderNav } from "@/components/features/FestivalHeaderNav";
import { FilterBar } from "@/components/features/FilterBar";
import { LineupGrid } from "@/components/features/LineupGrid";
import { LineupIndex } from "@/components/features/LineupIndex";
import type { FestivalSummary, LineupEntryDTO } from "@/components/features/types";
import { EmptyState } from "@/components/ui/EmptyState";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { adminEditionEditPath, festivalCartelPath } from "@/domain/festival-routes";
import { matchesEntryFilters, resolveStatusOnRating } from "@/domain/rating";
import type { ArtistStatus, RatingFilter, StatusFilter, ViewMode } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

const ArtistDrawer = dynamic(() =>
  import("@/components/features/ArtistDrawer").then((mod) => mod.ArtistDrawer),
);

interface LineupWorkspaceProps {
  festival: FestivalSummary;
  isInMyFestivals?: boolean;
  isAdmin?: boolean;
  initialEntries: LineupEntryDTO[];
  initialQuery: string;
  initialStatus: StatusFilter;
  initialRating: RatingFilter;
  initialView: ViewMode;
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
  | { type: "statusEntry"; entryId: string; status: ArtistStatus }
  | { type: "notesEntry"; entryId: string; preNotes: string }
  | {
      type: "entry";
      entryId: string;
      patch: {
        day: string | null;
        stage: string | null;
        setTime: string | null;
        liveRating: number | null;
        liveNotes: string;
      };
    };

function applyOptimistic(entries: LineupEntryDTO[], action: OptimisticAction): LineupEntryDTO[] {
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

export function LineupWorkspace({
  festival,
  isInMyFestivals = true,
  isAdmin = false,
  initialEntries,
  initialQuery,
  initialStatus,
  initialRating,
  initialView,
}: LineupWorkspaceProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [inMyFestivals, setInMyFestivals] = useState(isInMyFestivals);
  const [addingToMine, setAddingToMine] = useState(false);

  useEffect(() => {
    setInMyFestivals(isInMyFestivals);
  }, [isInMyFestivals]);

  const handleAddCurrentEdition = async () => {
    setActionError(null);
    setAddingToMine(true);
    try {
      const res = await addEditionToMyFestivalsAction(festival.id);
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      setInMyFestivals(true);
      router.refresh();
    } catch {
      setActionError(dict.common.unexpectedError);
    } finally {
      setAddingToMine(false);
    }
  };

  const [baseEntries, setBaseEntries] = useState<LineupEntryDTO[]>(initialEntries);
  const [optimisticEntries, addOptimistic] = useOptimistic(baseEntries, applyOptimistic);
  const [, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);

  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [rating, setRating] = useState<RatingFilter>(initialRating);
  const [view, setView] = useState<ViewMode>(initialView);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [openEntryId, setOpenEntryId] = useState<string | null>(null);
  const [hasOpenedDrawer, setHasOpenedDrawer] = useState(false);
  const [isWideViewport, setIsWideViewport] = useState(false);

  useEffect(() => {
    if (openEntryId !== null) {
      setHasOpenedDrawer(true);
    }
  }, [openEntryId]);

  useEffect(() => {
    setBaseEntries(initialEntries);
  }, [initialEntries]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 100rem)");
    const sync = () => setIsWideViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Update URL search params via native History API (integrated with Next.js 16 router)
  // so typing in the search bar or toggling filters never triggers a server RSC roundtrip.
  const syncUrlParams = (patch: {
    q?: string;
    status?: StatusFilter;
    rating?: RatingFilter;
    view?: ViewMode;
  }) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("festival");

    const nextQ = patch.q ?? query;
    const nextStatus = patch.status ?? status;
    const nextRating = patch.rating ?? rating;
    const nextView = patch.view ?? view;

    if (nextQ.trim()) {
      params.set("q", nextQ.trim());
    } else {
      params.delete("q");
    }

    if (nextStatus !== "ALL") {
      params.set("status", nextStatus);
    } else {
      params.delete("status");
    }

    if (nextRating !== "ALL") {
      params.set("rating", nextRating);
    } else {
      params.delete("rating");
    }

    if (nextView !== "grid") {
      params.set("view", nextView);
    } else {
      params.delete("view");
    }

    const basePath = festivalCartelPath(festival);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `${basePath}?${qs}` : basePath);
  };

  const visibleEntries = optimisticEntries.filter((entry) =>
    matchesEntryFilters(
      {
        billingName: entry.billingName,
        subtitle: entry.subtitle,
        day: entry.day,
        stage: entry.stage,
        preRating: entry.preRating,
        status: entry.status,
        preNotes: entry.preNotes,
        artists: entry.artists,
      },
      { query: deferredQuery, status, rating },
    ),
  );

  const handleRateArtist = (artistId: string, value: number | null) => {
    setActionError(null);
    startTransition(async () => {
      addOptimistic({ type: "rateArtist", artistId, rating: value });
      const res = await setArtistRatingAction({ artistId, rating: value });
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      setBaseEntries((prev) =>
        applyOptimistic(prev, {
          type: "rateArtist",
          artistId: res.data.id,
          rating: res.data.rating,
        }),
      );
    });
  };

  const handleNotesSaved = (artistId: string, notes: string) => {
    setBaseEntries((prev) => applyOptimistic(prev, { type: "notesArtist", artistId, notes }));
  };

  const handleRateEntry = (entryId: string, value: number | null) => {
    setActionError(null);
    startTransition(async () => {
      const current = optimisticEntries.find((entry) => entry.id === entryId);
      const nextStatus = resolveStatusOnRating(current?.status ?? "PENDING", value);
      addOptimistic({ type: "rateEntry", entryId, preRating: value, status: nextStatus });
      const res = await setEntryPreRatingAction({ entryId, preRating: value });
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      setBaseEntries((prev) =>
        applyOptimistic(prev, {
          type: "rateEntry",
          entryId: res.data.id,
          preRating: res.data.preRating,
          status: res.data.status,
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
      setBaseEntries((prev) =>
        applyOptimistic(prev, {
          type: "statusEntry",
          entryId: res.data.id,
          status: res.data.status,
        }),
      );
    });
  };

  const handlePreNotesSaved = (entryId: string, preNotes: string) => {
    setBaseEntries((prev) => applyOptimistic(prev, { type: "notesEntry", entryId, preNotes }));
  };

  const handleEntryUpdated = (
    entryId: string,
    patch: {
      day: string | null;
      stage: string | null;
      setTime: string | null;
      liveRating: number | null;
      liveNotes: string;
    },
  ) => {
    setBaseEntries((prev) => applyOptimistic(prev, { type: "entry", entryId, patch }));
  };

  const actionsRef = useRef({
    rateEntry: handleRateEntry,
    statusEntry: handleStatusEntry,
  });

  useEffect(() => {
    actionsRef.current = {
      rateEntry: handleRateEntry,
      statusEntry: handleStatusEntry,
    };
  });

  // Keyboard triage for ÍNDICE view + global '/' search shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (event.key === "Escape") {
        if (isTyping && target instanceof HTMLElement) {
          target.blur();
          return;
        }
        if (openEntryId && isWideViewport) {
          setOpenEntryId(null);
        }
        return;
      }

      if (isTyping || openEntryId !== null) {
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (view !== "index" || visibleEntries.length === 0) {
        return;
      }

      const clampedIdx = Math.min(focusedIndex, visibleEntries.length - 1);
      const current = visibleEntries[clampedIdx];

      if (event.key === "ArrowDown" || event.key === "j") {
        event.preventDefault();
        setFocusedIndex((prev) => Math.min(visibleEntries.length - 1, prev + 1));
      } else if (event.key === "ArrowUp" || event.key === "k") {
        event.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
      } else if (["1", "2", "3", "4", "5"].includes(event.key) && current) {
        event.preventDefault();
        const value = Number(event.key);
        actionsRef.current.rateEntry(current.id, current.preRating === value ? null : value);
      } else if ((event.key === "0" || event.key === "x") && current) {
        event.preventDefault();
        actionsRef.current.statusEntry(current.id, "DISCARDED");
      } else if (event.key === "Enter" && current) {
        event.preventDefault();
        setOpenEntryId(current.id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, visibleEntries, focusedIndex, openEntryId, isWideViewport]);

  const openEntry = optimisticEntries.find((entry) => entry.id === openEntryId) ?? null;
  const showInlinePane = isWideViewport && openEntry !== null;

  return (
    <main className="w-full">
      <FestivalHeaderNav
        brandSlug={festival.brandSlug}
        name={festival.name}
        year={festival.year}
        location={festival.location}
        activeTab="cartel"
        rightSlot={
          !inMyFestivals ? (
            <HairlineButton
              variant="acid"
              size="sm"
              disabled={addingToMine}
              onClick={() => void handleAddCurrentEdition()}
            >
              {dict.catalog.addEditionAction}
            </HairlineButton>
          ) : undefined
        }
      />

      <FilterBar
        searchInputRef={searchInputRef}
        query={query}
        status={status}
        rating={rating}
        view={view}
        onQueryChange={(next) => {
          setQuery(next);
          setFocusedIndex(0);
          syncUrlParams({ q: next });
        }}
        onStatusChange={(next) => {
          setStatus(next);
          setFocusedIndex(0);
          syncUrlParams({ status: next });
        }}
        onRatingChange={(next) => {
          setRating(next);
          setFocusedIndex(0);
          syncUrlParams({ rating: next });
        }}
        onViewChange={(next) => {
          setView(next);
          syncUrlParams({ view: next });
        }}
      />

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-line bg-surface px-6 py-2.5 font-mono text-xs text-ink"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="cursor-pointer font-mono text-xs uppercase text-ink-muted hover:text-ink"
          >
            {dict.common.close}
          </button>
        </div>
      ) : null}

      <div className={showInlinePane ? "wide:grid wide:grid-cols-[minmax(0,1fr)_440px]" : ""}>
        <div className="min-w-0">
          {visibleEntries.length === 0 ? (
            <EmptyState
              title={
                baseEntries.length === 0
                  ? dict.workspace.emptyLineupTitle
                  : dict.workspace.noMatchesTitle
              }
              description={
                baseEntries.length === 0
                  ? isAdmin
                    ? dict.workspace.emptyLineupDescription
                    : dict.workspace.emptyLineupDescriptionUser
                  : dict.workspace.noMatchesDescription
              }
              action={
                baseEntries.length === 0 && isAdmin ? (
                  <Link
                    href={adminEditionEditPath(festival)}
                    className="inline-flex border border-acid bg-acid px-5 py-3 font-mono text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                  >
                    {dict.workspace.emptyLineupAction}
                  </Link>
                ) : undefined
              }
            />
          ) : view === "grid" ? (
            <LineupGrid
              entries={visibleEntries}
              selectedEntryId={openEntryId}
              compactForPane={showInlinePane}
              onSelectEntry={(id) => setOpenEntryId(id)}
            />
          ) : (
            <LineupIndex
              entries={visibleEntries}
              focusedIndex={Math.min(focusedIndex, visibleEntries.length - 1)}
              onFocusIndex={setFocusedIndex}
              onSelectEntry={(id) => setOpenEntryId(id)}
              onQuickRate={handleRateEntry}
              onQuickDiscard={(entryId) => handleStatusEntry(entryId, "DISCARDED")}
            />
          )}
        </div>

        {showInlinePane ? (
          <ArtistDrawer
            mode="inline"
            entry={openEntry}
            isAdmin={isAdmin}
            onClose={() => setOpenEntryId(null)}
            onRateArtist={handleRateArtist}
            onNotesSaved={handleNotesSaved}
            onRateEntry={handleRateEntry}
            onStatusEntry={handleStatusEntry}
            onPreNotesSaved={handlePreNotesSaved}
            onEntryUpdated={handleEntryUpdated}
            onEntryArtistsSaved={() => router.refresh()}
          />
        ) : null}
      </div>

      {!isWideViewport && (hasOpenedDrawer || openEntry !== null) ? (
        <ArtistDrawer
          mode="drawer"
          entry={openEntry}
          isAdmin={isAdmin}
          onClose={() => setOpenEntryId(null)}
          onRateArtist={handleRateArtist}
          onNotesSaved={handleNotesSaved}
          onRateEntry={handleRateEntry}
          onStatusEntry={handleStatusEntry}
          onPreNotesSaved={handlePreNotesSaved}
          onEntryUpdated={handleEntryUpdated}
          onEntryArtistsSaved={() => router.refresh()}
        />
      ) : null}
    </main>
  );
}
