"use client";

import { useEffect, useRef } from "react";
import type { LineupEntryDTO } from "@/components/features/types";
import { RatingControl } from "@/components/ui/RatingControl";
import { formatEntryScheduleSummary, parseEntrySlots } from "@/domain/entry-slots";
import { useI18n } from "@/i18n/context";

interface LineupIndexProps {
  entries: LineupEntryDTO[];
  focusedIndex: number;
  keyboardFocusSeq?: number;
  isPastFestival?: boolean;
  canRateEntry?: boolean;
  onFocusIndex: (index: number) => void;
  onSelectEntry: (entryId: string) => void;
  onQuickRate: (entryId: string, rating: number | null) => void;
}

export function LineupIndex({
  entries,
  focusedIndex,
  keyboardFocusSeq = 0,
  isPastFestival = false,
  canRateEntry = true,
  onFocusIndex,
  onSelectEntry,
  onQuickRate,
}: LineupIndexProps) {
  const { dict } = useI18n();
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const lastKeyboardSeqRef = useRef(keyboardFocusSeq);

  useEffect(() => {
    if (keyboardFocusSeq === lastKeyboardSeqRef.current) {
      return;
    }
    lastKeyboardSeqRef.current = keyboardFocusSeq;
    const row = rowRefs.current.get(focusedIndex);
    row?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, keyboardFocusSeq]);

  return (
    <section aria-label={dict.workspace.indexAria} className="w-full">
      {entries.map((entry, idx) => {
        const lead = entry.artists[0];
        if (!lead) {
          return null;
        }
        const rating = isPastFestival ? entry.liveRating : entry.preRating;
        const isFocused = idx === focusedIndex;
        const noteText = isPastFestival
          ? entry.liveNotes.trim().length > 0
            ? entry.liveNotes
            : entry.preNotes.trim().length > 0
              ? entry.preNotes
              : (entry.artists.find((a) => a.notes.trim().length > 0)?.notes ?? "—")
          : entry.preNotes.trim().length > 0
            ? entry.preNotes
            : (entry.artists.find((a) => a.notes.trim().length > 0)?.notes ?? "—");
        const artistRefs =
          entry.artists.length > 1
            ? entry.artists.map((artist) => `${artist.name} ${artist.rating ?? "—"}/5`).join(" · ")
            : lead.rating !== null
              ? dict.drawer.artistGlobalShort(lead.rating)
              : null;
        const entrySlots = parseEntrySlots(entry.slots, {
          day: entry.day,
          stage: entry.stage,
          setTime: entry.setTime,
        });
        const scheduleSummary = formatEntryScheduleSummary(
          { day: entry.day, stage: entry.stage, setTime: entry.setTime, slots: entrySlots },
          dict.common.tba,
        );

        return (
          <div
            key={entry.id}
            ref={(el) => {
              if (el) {
                rowRefs.current.set(idx, el);
              } else {
                rowRefs.current.delete(idx);
              }
            }}
            data-focused={isFocused ? "true" : "false"}
            className={`grid min-h-[58px] grid-cols-[40px_1fr] items-center border-b border-line border-l-4 py-2.5 pr-4 transition-colors md:grid-cols-[54px_minmax(180px,2fr)_140px_minmax(140px,2fr)_216px] md:py-0 md:pr-0 ${
              idx >= 20 ? "kue-deferred-row" : ""
            } ${
              isFocused
                ? "border-l-acid bg-surface"
                : "border-l-transparent hover:border-l-acid hover:bg-surface"
            }`}
          >
            <div className="pl-3 font-mono text-[0.74rem] text-ink-muted md:pl-3.5 md:text-[0.76rem]">
              {String(idx + 1).padStart(2, "0")}
            </div>

            <button
              type="button"
              onMouseEnter={() => onFocusIndex(idx)}
              onFocus={() => onFocusIndex(idx)}
              onClick={() => onSelectEntry(entry.id)}
              className="flex min-w-0 cursor-pointer flex-col gap-0.5 px-2 py-1 text-left md:px-3 md:py-2.5"
            >
              <div className="flex w-full min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span className="font-display text-[1.08rem] font-bold leading-snug md:text-[1.05rem]">
                    {entry.billingName}
                  </span>
                  {entry.subtitle ? (
                    <span className="font-serif text-[0.98rem] italic text-ink-muted md:text-[1rem]">
                      {entry.subtitle}
                    </span>
                  ) : null}
                  {entrySlots.length > 1 ? (
                    <span className="border border-acid/60 bg-surface px-1.5 py-0.5 font-mono text-[0.62rem] font-semibold uppercase text-ink">
                      {dict.workspace.setsBadge(entrySlots.length)}
                    </span>
                  ) : null}
                  {entry.artists.length > 1 ? (
                    <span className="border border-line px-1.5 py-0.5 font-mono text-[0.65rem] uppercase text-ink-muted">
                      {dict.workspace.artistsBadgeShort(entry.artists.length)}
                    </span>
                  ) : null}
                </div>
                {isPastFestival && entry.preRating !== null ? (
                  <span
                    title={dict.drawer.preRatingAria(entry.preRating)}
                    className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[0.64rem] uppercase text-ink-muted"
                  >
                    {dict.drawer.preBadge(entry.preRating)}
                  </span>
                ) : null}
              </div>
              {artistRefs ? (
                <span className="w-full truncate font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
                  {artistRefs}
                </span>
              ) : null}
            </button>

            <div className="truncate font-mono text-[0.74rem] uppercase text-ink-muted max-md:hidden">
              {scheduleSummary}
            </div>

            <div className="truncate px-3 font-serif text-[1rem] text-ink-muted max-md:hidden">
              {noteText}
            </div>

            {canRateEntry ? (
              <div className="col-span-2 mt-2 pl-10 md:col-span-1 md:mt-0 md:flex md:justify-end md:pl-0 md:pr-4">
                <RatingControl
                  compact
                  value={rating}
                  onRate={(value) => {
                    onFocusIndex(idx);
                    onQuickRate(entry.id, value);
                  }}
                />
              </div>
            ) : (
              <div className="hidden md:block" />
            )}
          </div>
        );
      })}
    </section>
  );
}
