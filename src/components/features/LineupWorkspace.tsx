"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { addEditionToMyFestivalsAction } from "@/actions/festival-actions";
import { FestivalHeaderNav } from "@/components/features/FestivalHeaderNav";
import { FilterBar } from "@/components/features/FilterBar";
import { LineupGrid } from "@/components/features/LineupGrid";
import { LineupIndex } from "@/components/features/LineupIndex";
import type { FestivalSummary, LineupEntryDTO } from "@/components/features/types";
import { useLineupEntryState } from "@/components/features/useLineupEntryState";
import { EmptyState } from "@/components/ui/EmptyState";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { ShareButton } from "@/components/ui/ShareButton";
import { useMediaQuery } from "@/components/ui/useMediaQuery";
import { adminEditionEditPath, festivalCartelPath } from "@/domain/festival-routes";
import { matchesEntryFilters } from "@/domain/rating";
import type { RatingFilter, StatusFilter, ViewMode } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

const ArtistDrawer = dynamic(() =>
  import("@/components/features/ArtistDrawer").then((mod) => mod.ArtistDrawer),
);

interface LineupWorkspaceProps {
  festival: FestivalSummary;
  isInMyFestivals?: boolean;
  isAdmin?: boolean;
  isPastFestival?: boolean;
  initialEntries: LineupEntryDTO[];
  initialQuery: string;
  initialStatus: StatusFilter;
  initialRating: RatingFilter;
  initialView: ViewMode;
  initialEntryId?: string | null;
}

export function LineupWorkspace({
  festival,
  isInMyFestivals = true,
  isAdmin = false,
  isPastFestival = false,
  initialEntries,
  initialQuery,
  initialStatus,
  initialRating,
  initialView,
  initialEntryId = null,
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

  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [rating, setRating] = useState<RatingFilter>(initialRating);
  const [postFilter, setPostFilter] = useState<"ALL" | "MUST_PRE" | "UNRATED" | "RATED">("ALL");
  const [view, setView] = useState<ViewMode>(initialView);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [keyboardFocusSeq, setKeyboardFocusSeq] = useState(0);
  const isWideViewport = useMediaQuery("(min-width: 100rem)");

  // Update URL search params via native History API (integrated with Next.js 16 router)
  // so typing in the search bar, toggling filters, or opening an entry never triggers a server RSC roundtrip.
  const syncUrlParams = (patch: {
    q?: string;
    status?: StatusFilter;
    rating?: RatingFilter;
    view?: ViewMode;
    entry?: string | null;
  }) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("festival");

    const nextQ = patch.q ?? query;
    const nextStatus = patch.status ?? status;
    const nextRating = patch.rating ?? rating;
    const nextView = patch.view ?? view;
    const nextEntry = patch.entry !== undefined ? patch.entry : openEntryId;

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

    if (nextEntry && nextEntry.trim().length > 0) {
      params.set("entry", nextEntry.trim());
    } else {
      params.delete("entry");
    }

    const basePath = festivalCartelPath(festival);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `${basePath}?${qs}` : basePath);
  };

  const {
    baseEntries,
    optimisticEntries,
    openEntryId,
    setOpenEntryId,
    openEntry,
    hasOpenedDrawer,
    actionError,
    setActionError,
    handleRateEntry,
    handleRateEntryLive,
    handleStatusEntry,
    drawerHandlers,
  } = useLineupEntryState({
    initialEntries,
    initialOpenEntryId: initialEntryId,
    onOpenEntryChange: (nextId) => syncUrlParams({ entry: nextId }),
    onCloseAfterMutation: () => router.refresh(),
  });

  const showPostTriage = isPastFestival && inMyFestivals;
  const totalCount = optimisticEntries.length;
  const liveRatedCount = optimisticEntries.filter((entry) => entry.liveRating !== null).length;
  const unratedLiveCount = totalCount - liveRatedCount;
  const mustPreCount = optimisticEntries.filter(
    (entry) => entry.preRating !== null && entry.preRating >= 4,
  ).length;
  const effectivePostFilter = postFilter === "MUST_PRE" && mustPreCount === 0 ? "ALL" : postFilter;

  const visibleEntries = optimisticEntries.filter((entry) => {
    if (showPostTriage) {
      if (effectivePostFilter === "MUST_PRE" && (entry.preRating === null || entry.preRating < 4)) {
        return false;
      }
      if (effectivePostFilter === "UNRATED" && entry.liveRating !== null) {
        return false;
      }
      if (effectivePostFilter === "RATED" && entry.liveRating === null) {
        return false;
      }
    }
    return matchesEntryFilters(
      {
        billingName: entry.billingName,
        subtitle: entry.subtitle,
        day: entry.day,
        stage: entry.stage,
        preRating: entry.preRating,
        liveRating: entry.liveRating,
        status: entry.status,
        preNotes: entry.preNotes,
        liveNotes: entry.liveNotes,
        artists: entry.artists,
      },
      {
        query: deferredQuery,
        status: isPastFestival ? "ALL" : status,
        rating,
        useLiveRating: isPastFestival,
      },
    );
  });

  const openEntryIndex =
    openEntryId !== null ? visibleEntries.findIndex((entry) => entry.id === openEntryId) : -1;
  const hasPrevEntry = openEntryIndex > 0;
  const hasNextEntry = openEntryIndex >= 0 && openEntryIndex < visibleEntries.length - 1;
  const entryPositionLabel =
    openEntryIndex >= 0 ? `${openEntryIndex + 1} / ${visibleEntries.length}` : null;
  const handlePrevEntry = () => {
    if (!hasPrevEntry) return;
    const prev = visibleEntries[openEntryIndex - 1];
    if (prev) {
      setFocusedIndex(openEntryIndex - 1);
      setOpenEntryId(prev.id);
    }
  };
  const handleNextEntry = () => {
    if (!hasNextEntry) return;
    const next = visibleEntries[openEntryIndex + 1];
    if (next) {
      setFocusedIndex(openEntryIndex + 1);
      setOpenEntryId(next.id);
    }
  };

  const actionsRef = useRef({
    rateEntry: handleRateEntry,
    rateEntryLive: handleRateEntryLive,
    statusEntry: handleStatusEntry,
    setOpenEntryId,
  });

  useEffect(() => {
    actionsRef.current = {
      rateEntry: handleRateEntry,
      rateEntryLive: handleRateEntryLive,
      statusEntry: handleStatusEntry,
      setOpenEntryId,
    };
  });

  // Keyboard triage for index view + global '/' search shortcut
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
        if (openEntry && isWideViewport) {
          actionsRef.current.setOpenEntryId(null);
        }
        return;
      }

      if (isTyping || openEntry !== null || event.metaKey || event.ctrlKey || event.altKey) {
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
        setKeyboardFocusSeq((prev) => prev + 1);
      } else if (event.key === "ArrowUp" || event.key === "k") {
        event.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
        setKeyboardFocusSeq((prev) => prev + 1);
      } else if (
        inMyFestivals &&
        !event.repeat &&
        ["1", "2", "3", "4", "5"].includes(event.key) &&
        current
      ) {
        event.preventDefault();
        const value = Number(event.key);
        if (isPastFestival) {
          actionsRef.current.rateEntryLive(current.id, current.liveRating === value ? null : value);
        } else {
          actionsRef.current.rateEntry(current.id, current.preRating === value ? null : value);
        }
      } else if (event.key === "Enter" && current) {
        event.preventDefault();
        actionsRef.current.setOpenEntryId(current.id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    view,
    visibleEntries,
    focusedIndex,
    openEntry,
    isWideViewport,
    isPastFestival,
    inMyFestivals,
  ]);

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
          <div className="flex flex-wrap items-center gap-2">
            <ShareButton
              url={festivalCartelPath(festival)}
              title={`${festival.name} ${festival.year} · KUE`}
              text={dict.share.festivalText(festival.name, festival.year)}
            />
            {!inMyFestivals ? (
              <HairlineButton
                variant="acid"
                size="sm"
                disabled={addingToMine}
                onClick={() => void handleAddCurrentEdition()}
              >
                {dict.catalog.addEditionAction}
              </HairlineButton>
            ) : null}
          </div>
        }
      />

      <FilterBar
        searchInputRef={searchInputRef}
        query={query}
        status={status}
        rating={rating}
        view={view}
        isPastFestival={isPastFestival}
        showPostFestivalHint={isPastFestival && inMyFestivals}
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

      {showPostTriage && totalCount > 0 ? (
        <section
          aria-label={dict.filters.postFestivalHint}
          className="border-b border-line bg-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ALL", label: dict.filters.postFilterAll(totalCount), show: true },
                  {
                    id: "MUST_PRE",
                    label: dict.filters.postFilterMustPre(mustPreCount),
                    show: mustPreCount > 0,
                  },
                  {
                    id: "UNRATED",
                    label: dict.filters.postFilterUnrated(unratedLiveCount),
                    show: true,
                  },
                  {
                    id: "RATED",
                    label: dict.filters.postFilterRated(liveRatedCount),
                    show: true,
                  },
                ] as const
              )
                .filter((pill) => pill.show)
                .map((pill) => {
                  const active = effectivePostFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setPostFilter(pill.id);
                        setFocusedIndex(0);
                      }}
                      className={`cursor-pointer border px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.06em] transition-colors ${
                        active
                          ? "border-acid bg-acid font-semibold text-acid-ink"
                          : "border-line bg-bg text-ink-muted hover:border-ink hover:text-ink"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
            </div>

            <div className="flex items-center gap-3 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
              <span>{dict.filters.postTriageProgress(liveRatedCount, totalCount)}</span>
              <div
                aria-hidden="true"
                className="hidden h-1.5 w-24 overflow-hidden border border-line bg-bg sm:block"
              >
                <div
                  className="h-full bg-acid transition-[width] duration-200"
                  style={{ width: `${Math.round((liveRatedCount / totalCount) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </section>
      ) : null}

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
              isPastFestival={isPastFestival}
              onSelectEntry={(id) => setOpenEntryId(id)}
            />
          ) : (
            <LineupIndex
              entries={visibleEntries}
              focusedIndex={Math.min(focusedIndex, visibleEntries.length - 1)}
              keyboardFocusSeq={keyboardFocusSeq}
              isPastFestival={isPastFestival}
              canRateEntry={inMyFestivals}
              onFocusIndex={setFocusedIndex}
              onSelectEntry={(id) => setOpenEntryId(id)}
              onQuickRate={isPastFestival ? handleRateEntryLive : handleRateEntry}
            />
          )}
        </div>

        {showInlinePane ? (
          <ArtistDrawer
            mode="inline"
            entry={openEntry}
            isAdmin={isAdmin}
            isPastFestival={isPastFestival}
            isInMyFestivals={inMyFestivals}
            onAddFestival={handleAddCurrentEdition}
            addingFestival={addingToMine}
            onClose={() => setOpenEntryId(null)}
            onPrevEntry={handlePrevEntry}
            onNextEntry={handleNextEntry}
            hasPrevEntry={hasPrevEntry}
            hasNextEntry={hasNextEntry}
            entryPositionLabel={entryPositionLabel}
            {...drawerHandlers}
            onEntryArtistsSaved={() => router.refresh()}
          />
        ) : null}
      </div>

      {!isWideViewport && (hasOpenedDrawer || openEntry !== null) ? (
        <ArtistDrawer
          mode="drawer"
          entry={openEntry}
          isAdmin={isAdmin}
          isPastFestival={isPastFestival}
          isInMyFestivals={inMyFestivals}
          onAddFestival={handleAddCurrentEdition}
          addingFestival={addingToMine}
          onClose={() => setOpenEntryId(null)}
          onPrevEntry={handlePrevEntry}
          onNextEntry={handleNextEntry}
          hasPrevEntry={hasPrevEntry}
          hasNextEntry={hasNextEntry}
          entryPositionLabel={entryPositionLabel}
          {...drawerHandlers}
          onEntryArtistsSaved={() => router.refresh()}
        />
      ) : null}
    </main>
  );
}
