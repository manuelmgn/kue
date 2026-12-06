"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { SocialPostList } from "@/components/features/SocialPostList";
import type {
  FestivalArchiveItemDTO,
  HomeEntryItemDTO,
  SocialPostItemDTO,
} from "@/components/features/types";
import {
  mergeHomeEntriesAsLineup,
  useLineupEntryState,
} from "@/components/features/useLineupEntryState";
import { Artwork } from "@/components/ui/Artwork";
import { IntentLink } from "@/components/ui/IntentLink";
import { festivalHomePath } from "@/domain/festival-routes";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

const ArtistDrawer = dynamic(() =>
  import("@/components/features/ArtistDrawer").then((mod) => mod.ArtistDrawer),
);

export interface HomeUpcomingCard extends FestivalArchiveItemDTO {
  daysUntil: number | null;
}

interface HomeViewProps {
  isAdmin?: boolean;
  upcomingFestivals: HomeUpcomingCard[];
  upNextEntries: HomeEntryItemDTO[];
  upNextTotal: number;
  recentlyRatedEntries: HomeEntryItemDTO[];
  friendsPosts: SocialPostItemDTO[];
}

function formatDateRange(
  startDate: string | null,
  endDate: string | null,
  year: number,
  locale: string,
): string {
  if (!startDate && !endDate) {
    return String(year);
  }
  const fmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const shortFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

  if (startDate && endDate && startDate !== endDate) {
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    if (start.getUTCFullYear() === end.getUTCFullYear()) {
      return `${shortFmt.format(start)} – ${fmt.format(end)}`;
    }
    return `${fmt.format(start)} – ${fmt.format(end)}`;
  }

  const single = new Date(`${startDate ?? endDate}T00:00:00.000Z`);
  return fmt.format(single);
}

export function HomeView({
  isAdmin = false,
  upcomingFestivals,
  upNextEntries,
  upNextTotal,
  recentlyRatedEntries,
  friendsPosts,
}: HomeViewProps) {
  const { locale, dict } = useI18n();
  const router = useRouter();

  const mergedEntries = useMemo(
    () => mergeHomeEntriesAsLineup(upNextEntries, recentlyRatedEntries),
    [upNextEntries, recentlyRatedEntries],
  );
  const {
    optimisticEntries,
    setOpenEntryId,
    openEntry,
    hasOpenedDrawer,
    actionError,
    setActionError,
    drawerHandlers,
  } = useLineupEntryState({
    initialEntries: mergedEntries,
    onCloseAfterMutation: () => router.refresh(),
  });
  const optimisticById = useMemo(
    () => new Map(optimisticEntries.map((entry) => [entry.id, entry])),
    [optimisticEntries],
  );

  const gridColsClass =
    upcomingFestivals.length <= 1
      ? "grid-cols-1"
      : upcomingFestivals.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-[1.35fr_1fr_1fr]";

  return (
    <main className="w-full min-h-[calc(100dvh-3rem)] sm:min-h-dvh">
      <h1 data-page-heading className="sr-only">
        {dict.nav.home}
      </h1>

      {/* Top Block: Up to 3 upcoming festivals (closest first) */}
      <section aria-labelledby="home-upcoming-heading" className="border-b border-line">
        <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
          <h2 id="home-upcoming-heading" className="font-semibold text-ink">
            {dict.nav.upcomingFestivals}
          </h2>
          <IntentLink href="/festivals" className="text-ink-muted transition-colors hover:text-ink">
            {dict.home.viewAllFestivals}
          </IntentLink>
        </div>

        <div className={`grid ${gridColsClass}`}>
          {upcomingFestivals.map((fest, idx) => {
            const isClosest = idx === 0;
            const formattedDates = formatDateRange(fest.startDate, fest.endDate, fest.year, locale);
            const href = festivalHomePath({ brandSlug: fest.brandSlug, year: fest.year });
            return (
              <IntentLink
                key={fest.id}
                href={href}
                showPendingBar
                className={`relative group flex flex-col justify-between gap-4 border-b border-line p-4 transition-colors hover:bg-surface sm:border-r sm:p-5 tablet-h:border-b-0 ${
                  isClosest ? "border-l-4 border-l-acid bg-surface" : ""
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                      {isClosest ? dict.home.closestLabel : dict.home.upcomingLabel}
                    </span>
                    {fest.daysUntil !== null && fest.daysUntil >= 0 ? (
                      <span
                        className={`px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] ${
                          isClosest
                            ? "border border-acid bg-acid font-semibold text-acid-ink"
                            : "border border-line text-ink-muted"
                        }`}
                      >
                        {fest.daysUntil === 0
                          ? dict.home.countdownToday
                          : dict.home.countdownDays(fest.daysUntil)}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-2 flex items-center gap-3">
                    {fest.logoPath ? (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-line bg-bg p-1">
                        {/* biome-ignore lint/performance/noImgElement: dynamic local/blob media route */}
                        <img
                          src={toMediaApiUrl(fest.logoPath) ?? undefined}
                          alt=""
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    ) : null}
                    <div
                      className={`font-display font-extrabold uppercase leading-[0.94] tracking-[-0.04em] text-ink ${
                        isClosest
                          ? "text-[clamp(1.75rem,3.6vw,2.75rem)]"
                          : "text-[clamp(1.45rem,2.6vw,2rem)]"
                      }`}
                    >
                      {fest.name} {fest.year}
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    {fest.location ? (
                      <span className="font-serif text-[1.08rem] italic text-ink-muted">
                        {fest.location}
                      </span>
                    ) : null}
                    <span className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
                      {formattedDates}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-line pt-2.5 font-mono text-[0.68rem] uppercase tracking-[0.06em]">
                  <span className="text-ink-muted">
                    {dict.workspace.artistsBadge(fest.entriesCount)}
                  </span>
                  <span
                    className={
                      isClosest
                        ? "font-semibold text-ink group-hover:underline"
                        : "text-ink-muted group-hover:text-ink"
                    }
                  >
                    {dict.home.enterFestival}
                  </span>
                </div>
              </IntentLink>
            );
          })}
        </div>
      </section>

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

      {/* Main Split: Friends Activity (Left) + Your Queue & Recently Rated (Right) */}
      <div className="grid grid-cols-1 tablet-h:grid-cols-[1.15fr_1fr]">
        {/* Friends Recent Ratings (all scores 1–5, no private text notes) */}
        <section
          aria-labelledby="home-friends-activity-heading"
          className="min-w-0 border-b border-line tablet-h:border-r tablet-h:border-b-0"
        >
          <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
            <h2 id="home-friends-activity-heading" className="font-semibold text-ink">
              {dict.home.friendsActivityTitle}
            </h2>
            <IntentLink href="/social" className="text-ink-muted transition-colors hover:text-ink">
              {dict.home.viewAllActivity}
            </IntentLink>
          </div>

          {friendsPosts.length === 0 ? (
            <p className="px-4 py-6 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.social.emptyFeedDescription}
            </p>
          ) : (
            <SocialPostList posts={friendsPosts} showAuthor />
          )}
        </section>

        {/* Your Listening Queue + Your Recently Rated */}
        <div className="flex min-w-0 flex-col">
          <section aria-labelledby="home-up-next-heading" className="border-b border-line">
            <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
              <h2 id="home-up-next-heading" className="font-semibold text-ink">
                {dict.home.yourQueueTitle}
              </h2>
              <span className="text-ink-muted">{upNextTotal}</span>
            </div>

            {upNextEntries.length === 0 ? (
              <p className="px-4 py-6 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
                {dict.home.upNextEmpty}
              </p>
            ) : (
              <ul className="grid grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-1 desktop:grid-cols-2">
                {upNextEntries.map((entry, idx) => {
                  const live = optimisticById.get(entry.entryId);
                  const status = live?.status ?? entry.status;
                  const artists = live?.artists ?? entry.artists;
                  const imageUrl = toMediaApiUrl(entry.imagePath);
                  const isListening = status === "LISTENING";
                  const responsiveVisibilityClass =
                    idx >= 12 ? "hidden wide:block" : idx >= 6 ? "hidden desktop:block" : "";
                  return (
                    <li
                      key={entry.entryId}
                      className={`border-b border-line transition-colors hover:bg-surface sm:border-r tablet-h:border-r-0 desktop:border-r ${responsiveVisibilityClass}`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenEntryId(entry.entryId)}
                        className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left sm:px-5"
                      >
                        <Artwork
                          src={imageUrl}
                          alt={entry.billingName}
                          seedText={entry.billingName}
                          variant="artist"
                          className="h-11 w-11 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span
                              className={`inline-block px-1.5 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.08em] ${
                                isListening
                                  ? "bg-acid font-semibold text-acid-ink"
                                  : "border border-line text-ink-muted"
                              }`}
                            >
                              {isListening
                                ? dict.drawer.statusListening
                                : dict.drawer.statusPending}
                            </span>
                            {entry.isCollaboration ? (
                              <span className="inline-block border border-line px-1.5 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.08em] text-ink-muted">
                                {dict.workspace.artistsBadgeShort(entry.artists.length)}
                              </span>
                            ) : null}
                            <span className="truncate font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted">
                              {entry.festivalName} {entry.festivalYear}
                            </span>
                          </div>
                          <div className="mt-1 truncate font-display text-[1.02rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                            {entry.billingName}
                          </div>
                          {artists.length > 0 ? (
                            <div className="mt-0.5 truncate font-mono text-[0.6rem] uppercase tracking-[0.05em] text-ink-muted">
                              {artists
                                .map((artist) => `${artist.name} ${artist.rating ?? "—"}/5`)
                                .join(" · ")}
                            </div>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="home-recently-rated-heading">
            <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
              <h2 id="home-recently-rated-heading" className="font-semibold text-ink">
                {dict.home.recentlyRatedTitle}
              </h2>
              <span className="text-ink-muted">{recentlyRatedEntries.length}</span>
            </div>

            {recentlyRatedEntries.length === 0 ? (
              <p className="px-4 py-6 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
                {dict.home.recentlyRatedEmpty}
              </p>
            ) : (
              <ul>
                {recentlyRatedEntries.slice(0, 5).map((entry) => {
                  const live = optimisticById.get(entry.entryId);
                  const displayRating = entry.isFestivalPast
                    ? live
                      ? live.liveRating
                      : entry.liveRating
                    : live
                      ? live.preRating
                      : entry.preRating;
                  const isHigh = displayRating !== null && displayRating >= 4;
                  return (
                    <li
                      key={entry.entryId}
                      className="border-b border-line transition-colors hover:bg-surface"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenEntryId(entry.entryId)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted">
                            {entry.festivalName} {entry.festivalYear}
                            {entry.isCollaboration
                              ? ` · ${dict.workspace.artistsBadgeShort(entry.artists.length)}`
                              : ""}
                          </div>
                          <div className="mt-0.5 truncate font-display text-[1.05rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                            {entry.billingName}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 border px-2 py-0.5 font-mono text-[0.74rem] ${
                            isHigh
                              ? "border-acid bg-acid font-semibold text-acid-ink"
                              : "border-line-strong text-ink"
                          }`}
                        >
                          {displayRating !== null ? `${displayRating}/5` : "—"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {hasOpenedDrawer || openEntry !== null ? (
        <ArtistDrawer
          mode="drawer"
          entry={openEntry}
          isAdmin={isAdmin}
          isPastFestival={openEntry?.isFestivalPast ?? false}
          onClose={() => setOpenEntryId(null)}
          {...drawerHandlers}
          onEntryArtistsSaved={() => router.refresh()}
        />
      ) : null}
    </main>
  );
}
