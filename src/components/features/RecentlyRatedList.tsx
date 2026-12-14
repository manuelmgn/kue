"use client";

import type { HomeEntryItemDTO, LineupEntryDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

interface RecentlyRatedListProps {
  entries: HomeEntryItemDTO[];
  optimisticById: Map<string, LineupEntryDTO>;
  onSelectEntry: (entryId: string) => void;
  /** "global" shows festival name + year; "festival" shows rank number, notes, and pre->live evolution. */
  variant: "global" | "festival";
  isFestivalUpcoming?: boolean;
}

/**
 * Shared Recently Rated artist list used on global Home and Festival Home.
 * Mirrors SocialPostList rhythm: 44x44 artist artwork, 1-or-2-line display title, and right score badge.
 */
export function RecentlyRatedList({
  entries,
  optimisticById,
  onSelectEntry,
  variant,
  isFestivalUpcoming = true,
}: RecentlyRatedListProps) {
  const { dict } = useI18n();

  if (entries.length === 0) {
    return (
      <p className="px-4 py-6 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
        {dict.home.recentlyRatedEmpty}
      </p>
    );
  }

  return (
    <ul>
      {entries.map((entry, idx) => {
        const live = optimisticById.get(entry.entryId);
        const isPast = variant === "global" ? Boolean(entry.isFestivalPast) : !isFestivalUpcoming;
        const displayRating = isPast
          ? live
            ? live.liveRating
            : entry.liveRating
          : live
            ? live.preRating
            : entry.preRating;
        const displayNotes =
          variant === "festival"
            ? isPast
              ? live
                ? live.liveNotes
                : entry.liveNotes
              : live
                ? live.preNotes
                : entry.preNotes
            : "";
        const imageUrl = toMediaApiUrl(entry.imagePath);

        return (
          <li
            key={entry.entryId}
            className="border-b border-line transition-colors hover:bg-surface last:border-b-0"
          >
            <button
              type="button"
              onClick={() => onSelectEntry(entry.entryId)}
              className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Artwork
                  src={imageUrl}
                  alt={entry.billingName}
                  seedText={entry.billingName}
                  variant="artist"
                  className="h-11 w-11 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted">
                    {variant === "global"
                      ? `${entry.festivalName} ${entry.festivalYear}`
                      : String(idx + 1).padStart(2, "0")}
                    {entry.isCollaboration
                      ? ` · ${dict.workspace.artistsBadgeShort(entry.artists.length)}`
                      : ""}
                  </div>
                  <div className="mt-0.5 line-clamp-2 font-display text-[1.08rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                    {entry.billingName}
                  </div>
                  {displayNotes.trim() ? (
                    <p className="mt-0.5 line-clamp-1 font-serif text-[0.96rem] italic text-ink-muted">
                      {displayNotes}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {variant === "festival" &&
                isPast &&
                entry.preRating !== null &&
                displayRating !== null ? (
                  <>
                    <span className="border border-line px-1.5 py-0.5 font-mono text-[0.68rem] text-ink-muted">
                      {entry.preRating}/5
                    </span>
                    <span aria-hidden="true" className="font-mono text-xs text-ink-muted">
                      →
                    </span>
                  </>
                ) : null}
                <ScoreBadge rating={displayRating} size="md" />
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
