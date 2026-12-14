"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FestivalHeaderNav } from "@/components/features/FestivalHeaderNav";
import { getSocialTypeLabel } from "@/components/features/FestivalSocialLinksField";
import { OfflineFestivalPreparation } from "@/components/features/OfflineFestivalPreparation";
import type { FestivalArchiveItemDTO, HomeEntryItemDTO } from "@/components/features/types";
import { useAddEditionMembership } from "@/components/features/useAddEditionMembership";
import {
  mergeHomeEntriesAsLineup,
  useLineupEntryState,
} from "@/components/features/useLineupEntryState";
import { Artwork } from "@/components/ui/Artwork";
import { FestivalLogo } from "@/components/ui/FestivalLogo";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { IntentLink } from "@/components/ui/IntentLink";
import { PageHeading } from "@/components/ui/MobileScrollHeader";
import { ShareButton } from "@/components/ui/ShareButton";
import { formatDateRange } from "@/domain/date-format";
import {
  deriveFestivalExternalLinks,
  festivalAgendaPath,
  festivalCartelPath,
  festivalHomePath,
} from "@/domain/festival-routes";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

const ArtistDrawer = dynamic(() =>
  import("@/components/features/ArtistDrawer").then((mod) => mod.ArtistDrawer),
);

interface FestivalHomeViewProps {
  festival: FestivalArchiveItemDTO;
  isInMyFestivals: boolean;
  isAdmin?: boolean;
  isUpcoming: boolean;
  daysUntil: number | null;
  upNextEntries: HomeEntryItemDTO[];
  upNextTotal: number;
  recentlyRatedEntries: HomeEntryItemDTO[];
}

export function FestivalHomeView({
  festival,
  isInMyFestivals,
  isAdmin = false,
  isUpcoming,
  daysUntil,
  upNextEntries,
  upNextTotal,
  recentlyRatedEntries,
}: FestivalHomeViewProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const {
    inMyFestivals: inMine,
    addingEdition: adding,
    removingEdition: removing,
    membershipError: addError,
    handleAddToMyFestivals,
    handleRemoveFromMyFestivals,
  } = useAddEditionMembership(festival.id, isInMyFestivals);

  const [openMenu, setOpenMenu] = useState<"social" | "options" | null>(null);
  const actionsBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (actionsBarRef.current && !actionsBarRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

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

  const formattedDates = formatDateRange(festival.startDate, festival.endDate, festival.year);
  const routeTarget = { brandSlug: festival.brandSlug, year: festival.year };
  const externalLinks = deriveFestivalExternalLinks(festival.name, festival.lineupSourceUrl);
  const socialLinkItems =
    festival.socialLinks && festival.socialLinks.length > 0
      ? festival.socialLinks.map((link) => ({
          key: `${link.type}-${link.url}`,
          href: link.url,
          label: `${getSocialTypeLabel(link.type, dict)} ↗`,
        }))
      : [
          {
            key: "official-web",
            href: externalLinks.officialWeb,
            label: dict.festivalHome.officialWeb,
          },
          {
            key: "instagram",
            href: externalLinks.instagram,
            label: dict.festivalHome.instagram,
          },
          {
            key: "youtube",
            href: externalLinks.youtube,
            label: dict.festivalHome.youtube,
          },
        ];

  const handleAdd = async () => {
    await handleAddToMyFestivals();
  };

  const handleRemove = async () => {
    const ok = await handleRemoveFromMyFestivals();
    if (ok) {
      setOpenMenu(null);
    }
  };

  return (
    <main className="w-full min-h-[calc(100dvh-3rem)] sm:min-h-dvh">
      {/* Monumental Festival Hero */}
      <section className="px-4 py-6 sm:px-6 sm:py-9">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <FestivalLogo
            logoPath={festival.logoPath}
            name={festival.name}
            alt={festival.name}
            size="lg"
            className="bg-surface"
          />
          <div className="flex flex-wrap items-center gap-2">
            {!isUpcoming ? (
              <span className="border border-line px-2 py-0.5 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
                {dict.festivalHome.pastEditionLabel}
              </span>
            ) : null}
            {daysUntil !== null && daysUntil >= 0 ? (
              <span className="border border-acid bg-acid px-2 py-0.5 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-acid-ink">
                {daysUntil === 0 ? dict.home.countdownToday : dict.home.countdownDays(daysUntil)}
              </span>
            ) : null}
            {!inMine ? (
              <HairlineButton
                variant="acid"
                size="sm"
                disabled={adding}
                onClick={() => void handleAdd()}
              >
                {dict.catalog.addEditionAction}
              </HairlineButton>
            ) : null}
            <ShareButton
              url={festivalHomePath(festival)}
              title={`${festival.name} ${festival.year} · KUE`}
              text={dict.share.festivalText(festival.name, festival.year)}
            />
          </div>
        </div>

        <div className="mt-3">
          <PageHeading className="font-display text-[clamp(2.25rem,7vw,4.75rem)] font-extrabold uppercase leading-[0.92] tracking-[-0.04em]">
            {festival.name} {festival.year}
          </PageHeading>
        </div>

        {addError ? (
          <p
            role="alert"
            className="mt-3 border border-line-strong bg-surface px-3.5 py-2 font-mono text-xs text-ink"
          >
            {addError}
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {festival.location ? (
            <p className="font-serif text-[1.25rem] italic text-ink-muted sm:text-[1.45rem]">
              {festival.location}
            </p>
          ) : null}
          <span className="font-mono text-[0.74rem] uppercase tracking-[0.06em] text-ink-muted">
            {formattedDates} · {dict.workspace.artistsBadge(festival.entriesCount)}
          </span>
        </div>

        <div
          ref={actionsBarRef}
          className="relative mt-6 flex flex-wrap items-center gap-2 sm:gap-2.5"
        >
          <IntentLink
            href={
              !isUpcoming && inMine
                ? festivalCartelPath(routeTarget, { view: "index" })
                : festivalCartelPath(routeTarget)
            }
            showPendingBar
            className="relative inline-flex border border-acid bg-acid px-3 py-2 font-mono text-[0.74rem] font-semibold uppercase tracking-[0.06em] text-acid-ink transition-opacity hover:opacity-90 sm:px-4 sm:py-2.5 sm:text-[0.76rem] sm:tracking-[0.08em]"
          >
            {!isUpcoming && inMine ? dict.festivalHome.rateLiveShows : dict.home.viewLineup}
          </IntentLink>
          <IntentLink
            href={festivalAgendaPath(routeTarget)}
            showPendingBar
            className="relative inline-flex border border-line px-3 py-2 font-mono text-[0.74rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated sm:px-4 sm:py-2.5 sm:text-[0.76rem] sm:tracking-[0.08em]"
          >
            {dict.home.viewSchedule}
          </IntentLink>

          {/* Unified Social Links Dropdown ("Redes") */}
          <div className="sm:relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === "social"}
              onClick={() => setOpenMenu((prev) => (prev === "social" ? null : "social"))}
              className={`inline-flex cursor-pointer items-center gap-1.5 border px-3 py-2 font-mono text-[0.74rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated sm:px-4 sm:py-2.5 sm:text-[0.76rem] sm:tracking-[0.08em] ${
                openMenu === "social" ? "border-ink bg-surface-elevated" : "border-line"
              }`}
            >
              <span>{dict.festivalHome.socialMenu}</span>
              <span aria-hidden="true" className="text-[0.64rem]">
                {openMenu === "social" ? "▴" : "▾"}
              </span>
            </button>

            {openMenu === "social" ? (
              <div
                role="menu"
                aria-label={dict.festivalHome.socialMenu}
                className="absolute right-0 top-full z-30 mt-1 min-w-[11.5rem] max-w-[calc(100vw-2rem)] border border-line-strong bg-surface shadow-sm sm:right-auto sm:left-0"
              >
                {socialLinkItems.map((link) => (
                  <a
                    key={link.key}
                    role="menuitem"
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpenMenu(null)}
                    className="block w-full border-b border-line px-3.5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.06em] text-ink transition-colors last:border-b-0 hover:bg-acid hover:font-semibold hover:text-acid-ink"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            ) : null}
          </div>

          {/* Options Dropdown (⋮): Remove from my festivals + Offline preparation */}
          <div className="sm:relative">
            <button
              type="button"
              aria-label={dict.festivalHome.moreOptions}
              aria-haspopup="menu"
              aria-expanded={openMenu === "options"}
              onClick={() => setOpenMenu((prev) => (prev === "options" ? null : "options"))}
              className={`inline-flex cursor-pointer items-center justify-center border px-2.5 py-2 text-ink transition-colors hover:border-ink hover:bg-surface-elevated sm:px-3 sm:py-2.5 ${
                openMenu === "options" ? "border-ink bg-surface-elevated" : "border-line"
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="currentColor"
                className="h-[1.1rem] w-4 sm:h-[1.14rem]"
              >
                <circle cx="8" cy="3" r="1.5" />
                <circle cx="8" cy="8" r="1.5" />
                <circle cx="8" cy="13" r="1.5" />
              </svg>
            </button>

            {openMenu === "options" ? (
              <div
                role="menu"
                aria-label={dict.festivalHome.moreOptions}
                className="absolute right-0 top-full z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] border border-line-strong bg-surface shadow-sm sm:right-auto sm:left-0"
              >
                {inMine ? (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={removing}
                    onClick={() => void handleRemove()}
                    className="block w-full cursor-pointer border-b border-line px-3.5 py-2.5 text-left font-mono text-[0.72rem] uppercase tracking-[0.06em] text-ink transition-colors hover:bg-surface-elevated disabled:opacity-50"
                  >
                    <span className="min-[360px]:hidden">{dict.catalog.removeFromMine}</span>
                    <span className="hidden min-[360px]:inline">
                      {dict.festivalHome.removeFromMyFestivals}
                    </span>
                  </button>
                ) : null}
                <OfflineFestivalPreparation
                  brandSlug={festival.brandSlug}
                  year={festival.year}
                  variant="menu"
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Level 2 Festival Navigation Strip */}
      <FestivalHeaderNav
        brandSlug={festival.brandSlug}
        name={festival.name}
        year={festival.year}
        activeTab="home"
        tabsOnly
      />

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

      {/* Festival-scoped Personal Activity (2-column split on Tablet H / Desktop / Wide for upcoming editions) */}
      <div
        className={
          isUpcoming
            ? "grid grid-cols-1 tablet-h:grid-cols-[1.2fr_1fr] wide:grid-cols-[1.5fr_1fr]"
            : "grid grid-cols-1"
        }
      >
        {/* Up Next in this Festival (upcoming editions only; past editions have no listening queue) */}
        {isUpcoming ? (
          <section
            aria-labelledby="fest-home-up-next-heading"
            className="border-b border-line tablet-h:border-r tablet-h:border-b-0"
          >
            <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
              <h2 id="fest-home-up-next-heading" className="font-semibold text-ink">
                {dict.home.upNextTitle}
              </h2>
              <span className="text-ink-muted">{upNextTotal}</span>
            </div>

            {upNextEntries.length === 0 ? (
              <p className="px-4 py-6 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
                {dict.home.upNextEmpty}
              </p>
            ) : (
              <ul className="grid grid-cols-1 sm:grid-cols-2 wide:grid-cols-3">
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
                      className={`border-b border-line transition-colors hover:bg-surface sm:border-r ${responsiveVisibilityClass}`}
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
                          className="h-12 w-12 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <span
                            className={`inline-block px-1.5 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.08em] ${
                              isListening
                                ? "bg-acid font-semibold text-acid-ink"
                                : "border border-line text-ink-muted"
                            }`}
                          >
                            {isListening ? dict.drawer.statusListening : dict.drawer.statusPending}
                          </span>
                          <div className="mt-1 truncate font-display text-[1.05rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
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
        ) : null}

        {/* Recently Rated in this Festival */}
        <section aria-labelledby="fest-home-recently-rated-heading">
          <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
            <h2 id="fest-home-recently-rated-heading" className="font-semibold text-ink">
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
              {recentlyRatedEntries.map((entry, idx) => {
                const live = optimisticById.get(entry.entryId);
                const displayRating = isUpcoming
                  ? live
                    ? live.preRating
                    : entry.preRating
                  : live
                    ? live.liveRating
                    : entry.liveRating;
                const displayNotes = isUpcoming
                  ? live
                    ? live.preNotes
                    : entry.preNotes
                  : live
                    ? live.liveNotes
                    : entry.liveNotes;
                const isHigh = displayRating !== null && displayRating >= 4;
                return (
                  <li
                    key={entry.entryId}
                    className="border-b border-line transition-colors hover:bg-surface"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenEntryId(entry.entryId)}
                      className="flex w-full cursor-pointer items-start justify-between gap-3 px-4 py-3.5 text-left sm:px-6"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted">
                          {String(idx + 1).padStart(2, "0")}
                          {entry.isCollaboration
                            ? ` · ${dict.workspace.artistsBadgeShort(entry.artists.length)}`
                            : ""}
                        </div>
                        <div className="mt-0.5 truncate font-display text-[1.1rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                          {entry.billingName}
                        </div>
                        {displayNotes.trim() ? (
                          <p className="mt-0.5 line-clamp-1 font-serif text-[0.98rem] italic text-ink-muted">
                            {displayNotes}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {!isUpcoming && entry.preRating !== null && displayRating !== null ? (
                          <>
                            <span className="border border-line px-1.5 py-0.5 font-mono text-[0.68rem] text-ink-muted">
                              {entry.preRating}/5
                            </span>
                            <span aria-hidden="true" className="font-mono text-xs text-ink-muted">
                              →
                            </span>
                          </>
                        ) : null}
                        <span
                          className={`border px-2 py-0.5 font-mono text-[0.74rem] ${
                            isHigh
                              ? "border-acid bg-acid font-semibold text-acid-ink"
                              : "border-line text-ink"
                          }`}
                        >
                          {displayRating !== null ? `${displayRating}/5` : "—"}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {hasOpenedDrawer || openEntry !== null ? (
        <ArtistDrawer
          mode="drawer"
          entry={openEntry}
          isAdmin={isAdmin}
          isPastFestival={!isUpcoming}
          isInMyFestivals={inMine}
          onAddFestival={handleAdd}
          addingFestival={adding}
          onClose={() => setOpenEntryId(null)}
          {...drawerHandlers}
          onEntryArtistsSaved={() => router.refresh()}
        />
      ) : null}
    </main>
  );
}
