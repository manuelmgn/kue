"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FestivalHeaderNav } from "@/components/features/FestivalHeaderNav";
import { OfflineFestivalPreparation } from "@/components/features/OfflineFestivalPreparation";
import type { FestivalSummary, LineupEntryDTO } from "@/components/features/types";
import { useLineupEntryState } from "@/components/features/useLineupEntryState";
import { EmptyState } from "@/components/ui/EmptyState";
import { IntentLink } from "@/components/ui/IntentLink";
import { RatingControl } from "@/components/ui/RatingControl";
import { ShareButton } from "@/components/ui/ShareButton";
import {
  isWakeLockSupported,
  readWakeLockPreference,
  useWakeLock,
  writeWakeLockPreference,
} from "@/components/ui/useWakeLock";
import { type EntryScheduleSlot, parseEntrySlots } from "@/domain/entry-slots";
import {
  festivalAgendaPath,
  festivalCartelPath,
  festivalComparisonPath,
} from "@/domain/festival-routes";
import { parseSetTimeMinutes } from "@/domain/group-planning";
import { useI18n } from "@/i18n/context";

const ArtistDrawer = dynamic(() =>
  import("@/components/features/ArtistDrawer").then((mod) => mod.ArtistDrawer),
);

interface FestivalModeViewProps {
  userId: string;
  festival: FestivalSummary;
  entries: LineupEntryDTO[];
  isPastFestival?: boolean;
  isInMyFestivals?: boolean;
  isAdmin?: boolean;
}

const ALL_DAYS_KEY = "__ALL__";

export function FestivalModeView({
  userId,
  festival,
  entries,
  isPastFestival = false,
  isInMyFestivals = true,
  isAdmin = false,
}: FestivalModeViewProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const [selectedDay, setSelectedDay] = useState<string>(ALL_DAYS_KEY);
  const [onlyMustSee, setOnlyMustSee] = useState<boolean>(true);
  const [offlineEntries, setOfflineEntries] = useState<LineupEntryDTO[]>(entries);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [wakeLockEnabled, setWakeLockEnabled] = useState(false);
  const wakeLock = useWakeLock(wakeLockEnabled);

  useEffect(() => {
    const supported = isWakeLockSupported();
    setWakeLockSupported(supported);
    if (supported) {
      setWakeLockEnabled(readWakeLockPreference());
    }
  }, []);

  const toggleWakeLock = () => {
    setWakeLockEnabled((prev) => {
      const next = !prev;
      writeWakeLockPreference(next);
      return next;
    });
  };

  const {
    optimisticEntries,
    setOpenEntryId,
    openEntry,
    hasOpenedDrawer,
    actionError,
    setActionError,
    handleRateEntryLive,
    drawerHandlers,
  } = useLineupEntryState({
    initialEntries: offlineEntries,
    onCloseAfterMutation: () => router.refresh(),
  });

  useEffect(() => {
    const cacheKey = `kue-festival-mode:v3:${userId}:${festival.slug}`;
    if (entries.length > 0) {
      setOfflineEntries(entries);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(entries));
      } catch {
        // Ignore storage quota errors
      }
      return;
    }

    if (typeof navigator !== "undefined" && navigator.onLine) {
      setOfflineEntries([]);
      return;
    }

    try {
      const saved = localStorage.getItem(cacheKey);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (
          Array.isArray(parsed) &&
          parsed.every(
            (item) =>
              typeof item === "object" &&
              item !== null &&
              typeof (item as { id?: unknown }).id === "string" &&
              typeof (item as { billingName?: unknown }).billingName === "string",
          )
        ) {
          setOfflineEntries(parsed as LineupEntryDTO[]);
        }
      }
    } catch {
      // Ignore malformed cache
    }
  }, [userId, festival.slug, entries]);

  const ratingFiltered = onlyMustSee
    ? optimisticEntries.filter((entry) =>
        isPastFestival
          ? (entry.preRating !== null && entry.preRating >= 4) || entry.liveRating !== null
          : entry.preRating !== null && entry.preRating >= 4,
      )
    : optimisticEntries;

  interface AgendaSlotItem {
    key: string;
    entry: LineupEntryDTO;
    slot: EntryScheduleSlot;
    slotIndex: number;
    slotCount: number;
    sortIndex: number;
  }

  const expandedSlots: AgendaSlotItem[] = [];
  ratingFiltered.forEach((entry, sortIndex) => {
    const slots = parseEntrySlots(entry.slots, {
      day: entry.day,
      stage: entry.stage,
      setTime: entry.setTime,
    });
    if (slots.length === 0) {
      expandedSlots.push({
        key: `${entry.id}:0`,
        entry,
        slot: { day: null, stage: null, setTime: null },
        slotIndex: 0,
        slotCount: 1,
        sortIndex,
      });
    } else {
      slots.forEach((slot, slotIndex) => {
        expandedSlots.push({
          key: `${entry.id}:${slotIndex}`,
          entry,
          slot,
          slotIndex,
          slotCount: slots.length,
          sortIndex,
        });
      });
    }
  });

  const uniqueDays = Array.from(
    new Set(
      expandedSlots.map((item) => item.slot.day).filter((day): day is string => Boolean(day)),
    ),
  );
  const days = [ALL_DAYS_KEY, ...uniqueDays];

  const dayOrder = new Map<string, number>(uniqueDays.map((day, index) => [day, index]));
  const sortAgendaSlots = (items: AgendaSlotItem[]): AgendaSlotItem[] =>
    [...items].sort((a, b) => {
      const aDayRank = a.slot.day
        ? (dayOrder.get(a.slot.day) ?? Number.MAX_SAFE_INTEGER - 1)
        : Number.MAX_SAFE_INTEGER;
      const bDayRank = b.slot.day
        ? (dayOrder.get(b.slot.day) ?? Number.MAX_SAFE_INTEGER - 1)
        : Number.MAX_SAFE_INTEGER;
      if (aDayRank !== bDayRank) {
        return aDayRank - bDayRank;
      }
      const aInterval = parseSetTimeMinutes(a.slot.setTime);
      const bInterval = parseSetTimeMinutes(b.slot.setTime);
      const aHasTime = aInterval !== null;
      const bHasTime = bInterval !== null;
      if (aHasTime !== bHasTime) {
        return aHasTime ? -1 : 1;
      }
      if (aInterval && bInterval && aInterval.startMinutes !== bInterval.startMinutes) {
        return aInterval.startMinutes - bInterval.startMinutes;
      }
      return a.sortIndex - b.sortIndex || a.slotIndex - b.slotIndex;
    });

  const effectiveDay = days.includes(selectedDay) ? selectedDay : ALL_DAYS_KEY;
  const visibleSlots = sortAgendaSlots(
    effectiveDay === ALL_DAYS_KEY
      ? expandedSlots
      : expandedSlots.filter((item) => item.slot.day === effectiveDay),
  );

  const visibleEntries = Array.from(
    new Map(visibleSlots.map((item) => [item.entry.id, item.entry])).values(),
  );

  const openEntryIndex =
    openEntry !== null ? visibleEntries.findIndex((entry) => entry.id === openEntry.id) : -1;
  const hasPrevEntry = openEntryIndex > 0;
  const hasNextEntry = openEntryIndex >= 0 && openEntryIndex < visibleEntries.length - 1;
  const entryPositionLabel =
    openEntryIndex >= 0 ? `${openEntryIndex + 1} / ${visibleEntries.length}` : null;
  const handlePrevEntry = () => {
    if (!hasPrevEntry) return;
    const prev = visibleEntries[openEntryIndex - 1];
    if (prev) setOpenEntryId(prev.id);
  };
  const handleNextEntry = () => {
    if (!hasNextEntry) return;
    const next = visibleEntries[openEntryIndex + 1];
    if (next) setOpenEntryId(next.id);
  };

  const renderAgendaItem = (item: AgendaSlotItem, idx: number) => {
    const { entry, slot, slotIndex, slotCount } = item;
    const rating = entry.preRating;
    const noteText =
      isPastFestival && entry.liveNotes.trim().length > 0
        ? entry.liveNotes
        : entry.preNotes.trim().length > 0
          ? entry.preNotes
          : (entry.artists.find((a) => a.notes.trim().length > 0)?.notes ?? "");
    const metaLine = [slot.day ?? dict.common.tba, slot.setTime, slot.stage]
      .filter(Boolean)
      .join(" · ");
    const isCollaboration = entry.artists.length > 1;

    return (
      <li
        key={item.key}
        className={`flex flex-col gap-2.5 border-b border-line px-4 py-3.5 transition-colors hover:bg-surface sm:px-5 ${
          idx >= 20 ? "kue-deferred-row" : ""
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => setOpenEntryId(entry.id)}
            className="min-w-0 flex-1 cursor-pointer text-left"
          >
            <div className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
              {metaLine}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
              <span className="font-display text-[1.08rem] font-extrabold leading-tight tracking-[-0.02em]">
                {entry.billingName}
              </span>
              {slotCount > 1 ? (
                <span className="border border-acid/60 bg-surface px-1.5 py-0.5 font-mono text-[0.6rem] font-semibold uppercase text-ink">
                  {dict.workspace.setNumberBadge(slotIndex + 1, slotCount)}
                </span>
              ) : null}
              {isCollaboration ? (
                <span className="border border-line px-1.5 py-0.5 font-mono text-[0.6rem] uppercase text-ink-muted">
                  {dict.workspace.artistsBadgeShort(entry.artists.length)}
                </span>
              ) : null}
            </div>
            {entry.subtitle ? (
              <div className="font-serif text-[0.98rem] italic text-ink-muted">
                {entry.subtitle}
              </div>
            ) : null}
            {isCollaboration ? (
              <div className="mt-0.5 truncate font-mono text-[0.6rem] uppercase tracking-[0.05em] text-ink-muted">
                {entry.artists
                  .map((artist) => `${artist.name} ${artist.rating ?? "—"}/5`)
                  .join(" · ")}
              </div>
            ) : null}
            {noteText ? (
              <p className="mt-1 line-clamp-2 font-serif text-[0.98rem] leading-snug text-ink-muted">
                {noteText}
              </p>
            ) : null}
          </button>

          <div className="flex shrink-0 flex-col items-end gap-1">
            {isPastFestival ? (
              rating !== null ? (
                <span
                  title={dict.drawer.preRatingAria(rating)}
                  className="border border-line px-1.5 py-0.5 font-mono text-[0.64rem] uppercase text-ink-muted"
                >
                  {dict.drawer.preBadge(rating)}
                </span>
              ) : null
            ) : (
              <>
                <span
                  className={`border px-2 py-0.5 font-mono text-[0.74rem] ${
                    rating !== null && rating >= 4
                      ? "border-acid bg-acid font-semibold text-acid-ink"
                      : "border-line text-ink-muted"
                  }`}
                >
                  {rating !== null ? `${rating}/5` : "—"}
                </span>
                {entry.liveRating !== null ? (
                  <span className="border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[0.62rem] font-semibold uppercase text-ink">
                    {dict.drawer.liveBadge(entry.liveRating)}
                  </span>
                ) : null}
              </>
            )}
          </div>
        </div>

        {isPastFestival && isInMyFestivals ? (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted">
              {dict.drawer.liveRatingLabel}
            </span>
            <RatingControl
              compact
              value={entry.liveRating}
              onRate={(value) => handleRateEntryLive(entry.id, value)}
            />
          </div>
        ) : null}
      </li>
    );
  };

  const dayColumns =
    effectiveDay === ALL_DAYS_KEY && uniqueDays.length > 1
      ? [
          ...uniqueDays.map((day) => ({
            key: day,
            label: day,
            items: sortAgendaSlots(expandedSlots.filter((item) => item.slot.day === day)),
          })),
          ...(expandedSlots.some((item) => !item.slot.day)
            ? [
                {
                  key: "__TBA__",
                  label: dict.common.tba,
                  items: sortAgendaSlots(expandedSlots.filter((item) => !item.slot.day)),
                },
              ]
            : []),
        ]
      : null;

  return (
    <main className="w-full">
      <FestivalHeaderNav
        brandSlug={festival.brandSlug}
        name={festival.name}
        year={festival.year}
        location={festival.location}
        activeTab="agenda"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            <ShareButton
              url={festivalAgendaPath(festival)}
              title={`${festival.name} ${festival.year} · KUE`}
              text={dict.share.agendaText(festival.name, festival.year)}
            />
            {wakeLockSupported ? (
              <button
                type="button"
                aria-pressed={wakeLockEnabled}
                title={
                  wakeLock.status === "denied" ? dict.pwa.wakeLockDenied : dict.pwa.wakeLockLabel
                }
                onClick={toggleWakeLock}
                className={`inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] transition-colors ${
                  wakeLockEnabled
                    ? "border-acid bg-acid font-semibold text-acid-ink"
                    : "border-line text-ink-muted hover:border-ink hover:text-ink"
                }`}
              >
                <span aria-hidden="true" className="text-[0.85rem] leading-none">
                  {wakeLockEnabled ? "☀" : "☾"}
                </span>
                {dict.pwa.wakeLockLabel}
              </button>
            ) : null}
            <OfflineFestivalPreparation brandSlug={festival.brandSlug} year={festival.year} />
            <IntentLink
              href={festivalComparisonPath(festival, { tab: "agenda" })}
              className="inline-flex border border-line px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
            >
              {dict.groupPlanning.openGroupAgendaLink}
            </IntentLink>
            <button
              type="button"
              aria-pressed={onlyMustSee}
              onClick={() => setOnlyMustSee((prev) => !prev)}
              className={`cursor-pointer border px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] transition-colors ${
                onlyMustSee
                  ? "border-acid bg-acid font-semibold text-acid-ink"
                  : "border-line text-ink-muted hover:border-ink hover:text-ink"
              }`}
            >
              {onlyMustSee ? dict.festivalMode.mustSeeLabel : dict.festivalMode.allSetsLabel}
            </button>
          </div>
        }
      />

      <div
        role="tablist"
        aria-label={dict.festivalMode.filterByDayAria}
        className="flex overflow-x-auto border-b border-line bg-bg"
      >
        {days.map((day) => {
          const isActive = effectiveDay === day;
          const label = day === ALL_DAYS_KEY ? dict.festivalMode.allDays : day;
          return (
            <button
              key={day}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedDay(day)}
              className={`shrink-0 cursor-pointer border-r border-line px-3.5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.06em] whitespace-nowrap transition-colors ${
                isActive
                  ? "bg-acid font-semibold text-acid-ink"
                  : "text-ink-muted hover:bg-surface hover:text-ink"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-xs text-ink sm:px-6"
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

      {visibleSlots.length === 0 ? (
        <EmptyState
          title={dict.festivalMode.emptyTitle}
          description={
            onlyMustSee
              ? dict.festivalMode.emptyMustSeeDescription
              : dict.festivalMode.emptyDayDescription
          }
          action={
            onlyMustSee ? (
              <button
                type="button"
                onClick={() => setOnlyMustSee(false)}
                className="cursor-pointer border border-line px-4 py-2 font-mono text-xs uppercase text-ink hover:border-ink"
              >
                {dict.festivalMode.showAllSets}
              </button>
            ) : (
              <IntentLink
                href={festivalCartelPath(festival)}
                className="inline-flex border border-acid bg-acid px-4 py-2 font-mono text-xs font-semibold uppercase text-acid-ink"
              >
                {dict.festivalMode.backToLineup}
              </IntentLink>
            )
          }
        />
      ) : dayColumns ? (
        <>
          <ul
            aria-label={dict.festivalMode.listAria}
            className="grid grid-cols-1 tablet-h:grid-cols-2 tablet-h:[&>li]:border-r tablet-h:[&>li]:border-line wide:hidden"
          >
            {visibleSlots.map(renderAgendaItem)}
          </ul>

          <section
            aria-label={dict.festivalMode.listAria}
            className="hidden wide:grid"
            style={{
              gridTemplateColumns: `repeat(${Math.min(dayColumns.length, 4)}, minmax(0, 1fr))`,
            }}
          >
            {dayColumns.map((col) => (
              <div key={col.key} className="border-r border-line last:border-r-0">
                <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] font-semibold uppercase tracking-[0.1em]">
                  <span>{col.label}</span>
                  <span className="text-ink-muted">{col.items.length}</span>
                </div>
                <ul>{col.items.map(renderAgendaItem)}</ul>
              </div>
            ))}
          </section>
        </>
      ) : (
        <ul
          aria-label={dict.festivalMode.listAria}
          className="grid grid-cols-1 tablet-h:grid-cols-2 tablet-h:[&>li]:border-r tablet-h:[&>li]:border-line"
        >
          {visibleSlots.map(renderAgendaItem)}
        </ul>
      )}
      {hasOpenedDrawer || openEntry !== null ? (
        <ArtistDrawer
          mode="drawer"
          entry={openEntry}
          isAdmin={isAdmin}
          isPastFestival={isPastFestival}
          isInMyFestivals={isInMyFestivals}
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
