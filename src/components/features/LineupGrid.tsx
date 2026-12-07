"use client";

import type { LineupEntryDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { CollaborationArtwork } from "@/components/ui/CollaborationArtwork";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { formatEntryScheduleSummary, parseEntrySlots } from "@/domain/entry-slots";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

interface LineupGridProps {
  entries: LineupEntryDTO[];
  onSelectEntry: (entryId: string) => void;
  selectedEntryId?: string | null;
  compactForPane?: boolean;
  isPastFestival?: boolean;
}

export function LineupGrid({
  entries,
  onSelectEntry,
  selectedEntryId = null,
  compactForPane = false,
  isPastFestival = false,
}: LineupGridProps) {
  const { dict } = useI18n();

  return (
    <section
      aria-label={dict.workspace.gridAria}
      className={`grid grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-3 desktop:grid-cols-4 ${
        compactForPane ? "wide:grid-cols-3" : "wide:grid-cols-5"
      }`}
    >
      {entries.map((entry, idx) => {
        const lead = entry.artists[0];
        const rating = isPastFestival ? entry.liveRating : entry.preRating;
        const isSelected = selectedEntryId === entry.id;
        const imageUrl = toMediaApiUrl(lead?.imagePath);
        const noteText = isPastFestival
          ? entry.liveNotes.trim().length > 0
            ? entry.liveNotes
            : entry.preNotes.trim().length > 0
              ? entry.preNotes
              : (entry.artists.find((a) => a.notes.trim().length > 0)?.notes ?? "")
          : entry.preNotes.trim().length > 0
            ? entry.preNotes
            : (entry.artists.find((a) => a.notes.trim().length > 0)?.notes ?? "");
        const isCollaboration = entry.artists.length > 1;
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
          <article
            key={entry.id}
            className={`group flex cursor-pointer flex-col gap-3.5 border-b border-line p-4 transition-colors hover:bg-surface sm:border-r ${
              idx >= 10 ? "kue-deferred-card" : ""
            } ${isSelected ? "bg-surface ring-1 ring-inset ring-acid" : ""}`}
          >
            <button
              type="button"
              onClick={() => onSelectEntry(entry.id)}
              className="flex flex-1 cursor-pointer flex-col gap-3.5 text-left"
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[0.72rem] tracking-[0.05em] text-ink-muted">
                <span className="truncate uppercase">
                  {String(idx + 1).padStart(2, "0")} · {scheduleSummary}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {entrySlots.length > 1 ? (
                    <span className="border border-acid/60 bg-surface px-1.5 py-0.5 font-mono text-[0.62rem] font-semibold uppercase text-ink">
                      {dict.workspace.setsBadge(entrySlots.length)}
                    </span>
                  ) : null}
                  {isPastFestival && entry.preRating !== null ? (
                    <span
                      title={dict.drawer.preRatingAria(entry.preRating)}
                      className="border border-line px-1.5 py-0.5 font-mono text-[0.64rem] uppercase text-ink-muted"
                    >
                      {dict.drawer.preBadge(entry.preRating)}
                    </span>
                  ) : null}
                  <ScoreBadge rating={rating} size="md" />
                </div>
              </div>

              <div className="relative w-full">
                {isCollaboration ? (
                  <CollaborationArtwork
                    artists={entry.artists}
                    maxItems={entry.artists.length === 2 ? 2 : 3}
                    bordered
                  />
                ) : (
                  <Artwork
                    src={imageUrl}
                    alt={entry.billingName}
                    seedText={entry.billingName}
                    variant="artist"
                    priority={idx === 0}
                    eager={idx > 0 && idx < 4}
                    className="aspect-[16/10] w-full"
                  />
                )}
                {isCollaboration ? (
                  <span className="absolute bottom-0 left-0 border-t border-r border-line bg-bg px-1.5 py-0.5 font-mono text-[0.65rem] uppercase tracking-[0.08em] text-ink">
                    {dict.workspace.artistsBadge(entry.artists.length)}
                  </span>
                ) : null}
              </div>

              <div>
                <h2 className="font-display text-[1.3rem] font-extrabold leading-[1.05] tracking-[-0.02em]">
                  {entry.billingName}
                </h2>
                {entry.subtitle ? (
                  <p className="mt-1 font-serif text-[1.1rem] italic text-ink-muted">
                    {entry.subtitle}
                  </p>
                ) : null}
                {isCollaboration ? (
                  <div className="mt-1.5 truncate font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
                    {entry.artists
                      .map((artist) => `${artist.name} ${artist.rating ?? "—"}★`)
                      .join(" · ")}
                  </div>
                ) : lead && lead.rating !== null ? (
                  <div className="mt-1.5 font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
                    {dict.drawer.artistGlobalShort(lead.rating)}
                  </div>
                ) : null}
              </div>

              {noteText ? (
                <p className="mt-auto truncate border-t border-line pt-2.5 font-serif text-[1rem] text-ink-muted">
                  {noteText}
                </p>
              ) : null}
            </button>
          </article>
        );
      })}
    </section>
  );
}
