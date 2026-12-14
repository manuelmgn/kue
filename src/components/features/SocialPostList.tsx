"use client";

import type { SocialPostItemDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { FestivalLogo } from "@/components/ui/FestivalLogo";
import { IntentLink } from "@/components/ui/IntentLink";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { formatShortDate } from "@/domain/date-format";
import { festivalEntryPath, festivalHomePath } from "@/domain/festival-routes";
import { toMediaApiUrl } from "@/domain/media-url";
import { useI18n } from "@/i18n/context";

interface SocialPostListProps {
  posts: SocialPostItemDTO[];
  showAuthor?: boolean;
}

function HeroScoreBlock({ rating }: { rating: number }) {
  const styleClass =
    rating >= 4
      ? "border-transparent bg-acid text-acid-ink"
      : rating === 3
        ? "border-line-strong bg-surface text-ink"
        : "border-line-strong bg-surface-elevated text-ink";

  return (
    <div
      className={`flex h-[50px] w-[62px] shrink-0 items-baseline justify-center gap-0.5 border pt-2.5 ${styleClass}`}
    >
      <span className="font-display text-[1.6rem] font-extrabold leading-none">{rating}</span>
      <span className="font-mono text-[0.64rem] font-semibold leading-none opacity-75">/5</span>
    </div>
  );
}

export function SocialPostList({ posts, showAuthor = true }: SocialPostListProps) {
  const { dict } = useI18n();

  return (
    <ul>
      {posts.map((post) => {
        const formattedDate = formatShortDate(post.createdAt);

        const targetHref =
          post.kind === "ARTIST_REVIEW" && post.artist
            ? `/search?q=${encodeURIComponent(post.artist.name)}`
            : post.kind === "FESTIVAL_ADDED" && post.festival
              ? festivalHomePath({
                  brandSlug: post.festival.brandSlug,
                  year: post.festival.year,
                })
              : post.festival && post.entry
                ? festivalEntryPath(
                    { brandSlug: post.festival.brandSlug, year: post.festival.year },
                    post.entry.id,
                  )
                : post.festival
                  ? festivalHomePath({
                      brandSlug: post.festival.brandSlug,
                      year: post.festival.year,
                    })
                  : null;

        const titleText =
          post.kind === "FESTIVAL_ADDED" && post.festival
            ? `${post.festival.name} ${post.festival.year}`
            : (post.entry?.billingName ?? post.artist?.name ?? "");

        const isLiveReview = post.kind === "LIVE_REVIEW";
        const hasPreToPost =
          isLiveReview &&
          post.rating !== null &&
          post.preRating !== null &&
          post.preRating !== undefined;

        const hasActionMeta =
          post.kind === "FESTIVAL_ADDED" ||
          post.kind === "ARTIST_REVIEW" ||
          Boolean(post.festival) ||
          isLiveReview ||
          post.kind === "ENTRY_PRE_REVIEW";

        return (
          <li
            key={post.id}
            className="border-b border-line transition-colors hover:bg-surface last:border-b-0"
          >
            <div className="px-4 py-3 sm:px-5">
              {/* Row 1: Author · Date · Action / Festival badge */}
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[0.64rem] uppercase tracking-[0.06em]">
                {showAuthor ? (
                  <IntentLink
                    href={`/u/${encodeURIComponent(post.author.username)}`}
                    className="inline-flex min-w-0 max-w-full items-center gap-1.5 font-semibold text-ink hover:underline"
                  >
                    <UserAvatar
                      avatarPath={post.author.avatarPath}
                      username={post.author.username}
                      displayName={post.author.displayName}
                      size="sm"
                    />
                    <span className="truncate">@{post.author.username}</span>
                  </IntentLink>
                ) : null}

                {formattedDate ? (
                  <>
                    {showAuthor ? (
                      <span aria-hidden="true" className="text-ink-muted">
                        ·
                      </span>
                    ) : null}
                    <span suppressHydrationWarning className="shrink-0 text-ink-muted">
                      {formattedDate}
                    </span>
                  </>
                ) : null}

                {(showAuthor || formattedDate) && hasActionMeta ? (
                  <span aria-hidden="true" className="text-ink-muted">
                    ·
                  </span>
                ) : null}

                {post.kind === "FESTIVAL_ADDED" ? (
                  <span className="text-ink-muted">{dict.social.postAddedFestival}</span>
                ) : post.kind === "ARTIST_REVIEW" ? (
                  <span className="text-ink-muted">{dict.social.postArtistReview}</span>
                ) : post.festival ? (
                  <IntentLink
                    href={festivalHomePath({
                      brandSlug: post.festival.brandSlug,
                      year: post.festival.year,
                    })}
                    className="inline-flex max-w-full items-stretch border border-line transition-colors hover:border-ink"
                  >
                    <span className="truncate bg-surface px-1.5 py-0.5 text-ink">
                      {post.festival.name} {post.festival.year}
                    </span>
                    {isLiveReview || post.kind === "ENTRY_PRE_REVIEW" ? (
                      <span className="shrink-0 border-l border-line px-1.5 py-0.5 text-ink-muted">
                        {isLiveReview ? dict.social.postLiveReview : dict.social.postEntryPreReview}
                      </span>
                    ) : null}
                  </IntentLink>
                ) : isLiveReview ? (
                  <span className="border border-line px-1.5 py-0.5 text-ink-muted">
                    {dict.social.postLiveReview}
                  </span>
                ) : post.kind === "ENTRY_PRE_REVIEW" ? (
                  <span className="border border-line px-1.5 py-0.5 text-ink-muted">
                    {dict.social.postEntryPreReview}
                  </span>
                ) : null}
              </div>

              {/* Row 2: Thumbnail + Title (up to 2 lines, vertically centered) + Score Block */}
              <div className="mt-1.5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {post.kind === "FESTIVAL_ADDED" ? (
                    <FestivalLogo
                      logoPath={post.festival?.logoPath}
                      name={post.festival?.name}
                      className="h-11 w-11"
                    />
                  ) : (
                    <Artwork
                      src={toMediaApiUrl(post.artist?.imagePath)}
                      alt={titleText}
                      seedText={titleText}
                      variant="artist"
                      className="h-11 w-11 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {targetHref ? (
                      <IntentLink
                        href={targetHref}
                        className="line-clamp-2 font-display text-[1.08rem] font-extrabold leading-tight tracking-[-0.02em] text-ink hover:underline"
                      >
                        {titleText}
                      </IntentLink>
                    ) : (
                      <div className="line-clamp-2 font-display text-[1.08rem] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                        {titleText}
                      </div>
                    )}

                    {post.kind === "FESTIVAL_ADDED" && post.festival?.location ? (
                      <div className="mt-0.5 hidden font-serif text-[0.94rem] italic text-ink-muted sm:block">
                        {post.festival.location}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Right Protagonist Score Area — ZERO written notes/comments; pre → post evolution on live reviews */}
                {post.rating !== null ? (
                  <div className="flex shrink-0 items-center gap-2">
                    {hasPreToPost && post.preRating !== null && post.preRating !== undefined ? (
                      <div className="flex items-center gap-1.5 font-mono text-ink-muted">
                        <span className="border border-line px-1.5 py-0.5 text-[0.72rem] font-semibold text-ink">
                          {post.preRating}/5
                        </span>
                        <span aria-hidden="true" className="text-xs text-ink-muted">
                          →
                        </span>
                      </div>
                    ) : null}
                    <HeroScoreBlock rating={post.rating} />
                  </div>
                ) : null}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
