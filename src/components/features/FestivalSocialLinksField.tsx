"use client";

import { useId } from "react";
import {
  FESTIVAL_SOCIAL_TYPES,
  type FestivalSocialLink,
  type FestivalSocialType,
  festivalSocialLinkSchema,
} from "@/domain/schemas";
import { useI18n } from "@/i18n/context";
import type { Dictionary } from "@/i18n/dictionaries";

export interface EditableSocialLinkRow {
  key: string;
  type: FestivalSocialType;
  url: string;
}

const SOCIAL_PLACEHOLDERS: Record<FestivalSocialType, string> = {
  WEBSITE: "https://www.rewirefestival.nl",
  INSTAGRAM: "https://www.instagram.com/rewirefestival",
  X: "https://x.com/rewirefestival",
  BLUESKY: "https://bsky.app/profile/rewirefestival.nl",
  YOUTUBE: "https://www.youtube.com/@rewirefestival",
  TIKTOK: "https://www.tiktok.com/@rewirefestival",
  FACEBOOK: "https://www.facebook.com/rewirefestival",
  BANDCAMP: "https://rewirefestival.bandcamp.com",
  SPOTIFY: "https://open.spotify.com/user/...",
  SOUNDCLOUD: "https://soundcloud.com/rewirefestival",
  TELEGRAM: "https://t.me/rewirefestival",
  OTHER: "https://...",
};

export function getSocialTypeLabel(type: FestivalSocialType, dict: Dictionary): string {
  switch (type) {
    case "WEBSITE":
      return dict.catalog.socialTypes.website;
    case "INSTAGRAM":
      return dict.catalog.socialTypes.instagram;
    case "X":
      return dict.catalog.socialTypes.x;
    case "BLUESKY":
      return dict.catalog.socialTypes.bluesky;
    case "YOUTUBE":
      return dict.catalog.socialTypes.youtube;
    case "TIKTOK":
      return dict.catalog.socialTypes.tiktok;
    case "FACEBOOK":
      return dict.catalog.socialTypes.facebook;
    case "BANDCAMP":
      return dict.catalog.socialTypes.bandcamp;
    case "SPOTIFY":
      return dict.catalog.socialTypes.spotify;
    case "SOUNDCLOUD":
      return dict.catalog.socialTypes.soundcloud;
    case "TELEGRAM":
      return dict.catalog.socialTypes.telegram;
    case "OTHER":
      return dict.catalog.socialTypes.other;
  }
}

export function toEditableSocialLinkRows(
  links: ReadonlyArray<FestivalSocialLink> | undefined,
): EditableSocialLinkRow[] {
  if (!links || links.length === 0) {
    return [];
  }
  return links.map((link, idx) => ({
    key: `social-${idx}-${link.type}`,
    type: link.type,
    url: link.url,
  }));
}

export function validateEditableSocialLinkRows(
  rows: ReadonlyArray<EditableSocialLinkRow>,
): { ok: true; links: FestivalSocialLink[] } | { ok: false } {
  const links: FestivalSocialLink[] = [];
  for (const row of rows) {
    const trimmed = row.url.trim();
    if (trimmed.length === 0) {
      return { ok: false };
    }
    const parsed = festivalSocialLinkSchema.safeParse({ type: row.type, url: trimmed });
    if (!parsed.success) {
      return { ok: false };
    }
    links.push(parsed.data);
  }
  return { ok: true, links };
}

interface FestivalSocialLinksFieldProps {
  rows: EditableSocialLinkRow[];
  onChange: (nextRows: EditableSocialLinkRow[]) => void;
}

export function FestivalSocialLinksField({ rows, onChange }: FestivalSocialLinksFieldProps) {
  const { dict } = useI18n();
  const baseId = useId();

  const handleAddRow = () => {
    const usedTypes = new Set(rows.map((r) => r.type));
    const nextType = FESTIVAL_SOCIAL_TYPES.find((t) => !usedTypes.has(t)) ?? "OTHER";
    const key = `social-${Date.now()}-${rows.length}`;
    onChange([...rows, { key, type: nextType, url: "" }]);
  };

  const handleUpdateRow = (index: number, patch: Partial<EditableSocialLinkRow>) => {
    onChange(rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const handleRemoveRow = (index: number) => {
    onChange(rows.filter((_, idx) => idx !== index));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
          {dict.catalog.socialLinksLabel}
        </span>
        <button
          type="button"
          onClick={handleAddRow}
          disabled={rows.length >= 20}
          className="cursor-pointer border border-line bg-bg px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-acid hover:bg-acid hover:font-semibold hover:text-acid-ink disabled:opacity-40"
        >
          {dict.catalog.addSocialLinkButton}
        </button>
      </div>

      {rows.length > 0 ? (
        <div className="flex flex-col gap-2">
          {rows.map((row, index) => (
            <div
              key={row.key}
              className="grid grid-cols-1 gap-2 sm:grid-cols-[170px_minmax(0,1fr)_auto]"
            >
              <select
                id={`${baseId}-type-${index}`}
                name={`socialType-${index}`}
                aria-label={`${dict.catalog.socialTypeAria} ${index + 1}`}
                value={row.type}
                onChange={(event) =>
                  handleUpdateRow(index, { type: event.target.value as FestivalSocialType })
                }
                className="border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
              >
                {FESTIVAL_SOCIAL_TYPES.map((socialType) => (
                  <option key={socialType} value={socialType}>
                    {getSocialTypeLabel(socialType, dict)}
                  </option>
                ))}
              </select>

              <input
                id={`${baseId}-url-${index}`}
                name={`socialUrl-${index}`}
                type="url"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label={`${dict.catalog.socialUrlAria} ${index + 1}`}
                value={row.url}
                onChange={(event) => handleUpdateRow(index, { url: event.target.value })}
                placeholder={SOCIAL_PLACEHOLDERS[row.type]}
                className="min-w-0 border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
              />

              <button
                type="button"
                onClick={() => handleRemoveRow(index)}
                className="cursor-pointer border border-line bg-bg px-2.5 py-2 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
              >
                {dict.catalog.removeSocialLinkButton}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
