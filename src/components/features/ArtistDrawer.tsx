"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  getArtistDetailAction,
  saveAlbumCustomUrlAction,
  saveArtistNotesAction,
  toggleAlbumPinAction,
} from "@/actions/artist-actions";
import { updateEntryScheduleAction } from "@/actions/entry-actions";
import type { ArtistDetailDTO, LineupEntryDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { Drawer } from "@/components/ui/Drawer";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { RatingControl } from "@/components/ui/RatingControl";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { getAlbumExternalLinks, getArtistExternalLinks } from "@/domain/external-links";
import { festivalCartelPath } from "@/domain/festival-routes";
import { toMediaApiUrl } from "@/domain/media-url";
import { sortAlbumsForShelf } from "@/domain/rating";
import type { ArtistStatus } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

const DisambiguateModal = dynamic(() =>
  import("@/components/features/DisambiguateModal").then((mod) => mod.DisambiguateModal),
);

const ARTIST_DETAIL_TTL_MS = 60_000;

interface ArtistDrawerProps {
  entry: LineupEntryDTO | null;
  mode?: "drawer" | "inline";
  isAdmin?: boolean;
  onClose: () => void;
  onRateArtist: (artistId: string, rating: number) => void;
  onStatusArtist: (artistId: string, status: ArtistStatus) => void;
  onNotesSaved: (artistId: string, notes: string) => void;
  onEntryUpdated: (
    entryId: string,
    patch: {
      day: string | null;
      stage: string | null;
      setTime: string | null;
      liveRating: number | null;
      liveNotes: string;
    },
  ) => void;
}

export function ArtistDrawer({
  entry,
  mode = "drawer",
  isAdmin = false,
  onClose,
  onRateArtist,
  onStatusArtist,
  onNotesSaved,
  onEntryUpdated,
}: ArtistDrawerProps) {
  const { dict } = useI18n();
  const statusLabels: Array<{ value: ArtistStatus; label: string }> = [
    { value: "PENDING", label: dict.drawer.statusPending },
    { value: "LISTENING", label: dict.drawer.statusListening },
    { value: "RATED", label: dict.drawer.statusRated },
    { value: "DISCARDED", label: dict.drawer.statusDiscarded },
  ];
  const [activeArtistIdx, setActiveArtistIdx] = useState(0);
  const [detail, setDetail] = useState<ArtistDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSaveState, setNotesSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [disambigOpen, setDisambigOpen] = useState(false);
  const [editingAlbumUrlId, setEditingAlbumUrlId] = useState<string | null>(null);
  const [albumUrlDraft, setAlbumUrlDraft] = useState("");
  const [albumUrlError, setAlbumUrlError] = useState<string | null>(null);

  // Inline schedule / live rating state for current festival entry
  const [dayDraft, setDayDraft] = useState("");
  const [stageDraft, setStageDraft] = useState("");
  const [timeDraft, setTimeDraft] = useState("");
  const [liveRatingDraft, setLiveRatingDraft] = useState<number | null>(null);
  const [liveNotesDraft, setLiveNotesDraft] = useState("");
  const [liveSaveState, setLiveSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [liveSaveError, setLiveSaveError] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedNotesRef = useRef<string>("");
  const detailCacheRef = useRef<Map<string, { data: ArtistDetailDTO; expiresAt: number }>>(
    new Map(),
  );

  const getCachedArtistDetail = (artistId: string): ArtistDetailDTO | null => {
    const entry = detailCacheRef.current.get(artistId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      detailCacheRef.current.delete(artistId);
      return null;
    }
    return entry.data;
  };

  const setCachedArtistDetail = (artistId: string, data: ArtistDetailDTO | null): void => {
    if (!data) {
      detailCacheRef.current.delete(artistId);
      return;
    }
    if (detailCacheRef.current.size > 120 && !detailCacheRef.current.has(artistId)) {
      const oldest = detailCacheRef.current.keys().next().value;
      if (oldest) detailCacheRef.current.delete(oldest);
    }
    detailCacheRef.current.set(artistId, { data, expiresAt: Date.now() + ARTIST_DETAIL_TTL_MS });
  };

  const activeSummary = entry?.artists[activeArtistIdx] ?? entry?.artists[0] ?? null;
  const activeArtistId = activeSummary?.id ?? null;
  const initialNotes = activeSummary?.notes ?? "";
  const initialArtistNotesRef = useRef<string>(initialNotes);

  useEffect(() => {
    initialArtistNotesRef.current = initialNotes;
  }, [initialNotes]);

  const entryId = entry?.id ?? null;
  const entryDay = entry?.day ?? "";
  const entryStage = entry?.stage ?? "";
  const entrySetTime = entry?.setTime ?? "";
  const entryLiveRating = entry?.liveRating ?? null;
  const entryLiveNotes = entry?.liveNotes ?? "";

  // Reset collaboration tab and modal state only when switching to a different lineup entry.
  useEffect(() => {
    setDisambigOpen(false);
    setEditingAlbumUrlId(null);
    setAlbumUrlError(null);
    if (entryId !== null) {
      setActiveArtistIdx(0);
    }
  }, [entryId]);

  // Keep schedule / live-rating draft fields synced with the entry prop.
  useEffect(() => {
    if (entryId) {
      setDayDraft(entryDay);
      setStageDraft(entryStage);
      setTimeDraft(entrySetTime);
      setLiveRatingDraft(entryLiveRating);
      setLiveNotesDraft(entryLiveNotes);
      setLiveSaveState("idle");
      setLiveSaveError(null);
    }
  }, [entryId, entryDay, entryStage, entrySetTime, entryLiveRating, entryLiveNotes]);

  const reloadArtistDetail = async (artistId: string) => {
    detailCacheRef.current.delete(artistId);
    setLoadingDetail(true);
    try {
      const data = await getArtistDetailAction(artistId);
      setCachedArtistDetail(artistId, data);
      setDetail(data);
    } catch {
      // Keep previous detail on transient fetch failure
    } finally {
      setLoadingDetail(false);
    }
  };

  // Fetch full detail and seed notes draft only when the active artist changes (never on note saves).
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    if (!activeArtistId) {
      setDetail(null);
      return;
    }

    let cancelled = false;
    const initialNotes = initialArtistNotesRef.current;
    setNotesDraft(initialNotes);
    lastSavedNotesRef.current = initialNotes;
    setNotesSaveState("idle");

    const cached = detailCacheRef.current.get(activeArtistId);
    if (cached && cached.expiresAt > Date.now()) {
      setDetail(cached.data);
      setLoadingDetail(false);
      return () => {
        cancelled = true;
        if (debounceRef.current) {
          clearTimeout(debounceRef.current);
          debounceRef.current = null;
        }
      };
    }
    if (cached) {
      detailCacheRef.current.delete(activeArtistId);
    }

    setDetail(null);
    setLoadingDetail(true);

    void getArtistDetailAction(activeArtistId)
      .then((data) => {
        if (data) {
          if (detailCacheRef.current.size > 120 && !detailCacheRef.current.has(activeArtistId)) {
            const oldest = detailCacheRef.current.keys().next().value;
            if (oldest) detailCacheRef.current.delete(oldest);
          }
          detailCacheRef.current.set(activeArtistId, {
            data,
            expiresAt: Date.now() + ARTIST_DETAIL_TTL_MS,
          });
        } else {
          detailCacheRef.current.delete(activeArtistId);
        }
        if (!cancelled) {
          setDetail(data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      });

    return () => {
      cancelled = true;
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [activeArtistId]);

  const flushNotesSave = async (artistId: string, text: string) => {
    if (text === lastSavedNotesRef.current) {
      return;
    }
    setNotesSaveState("saving");
    try {
      const res = await saveArtistNotesAction({ artistId, notes: text });
      if (!res.ok) {
        setNotesSaveState("error");
        return;
      }
      lastSavedNotesRef.current = res.data.notes;
      const existingCached = getCachedArtistDetail(artistId);
      if (existingCached) {
        setCachedArtistDetail(artistId, { ...existingCached, notes: res.data.notes });
      }
      onNotesSaved(artistId, res.data.notes);
      setNotesSaveState("saved");
    } catch {
      setNotesSaveState("error");
    }
  };

  const handleNotesChange = (value: string) => {
    setNotesDraft(value);
    setNotesSaveState("idle");
    if (!activeSummary) {
      return;
    }
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    const targetId = activeSummary.id;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void flushNotesSave(targetId, value);
    }, 600);
  };

  const handleTogglePin = async (albumId: string, currentlyPinned: boolean) => {
    const nextPinned = !currentlyPinned;
    const applyPin = (pinned: boolean) =>
      setDetail((prev) => {
        if (!prev) {
          return prev;
        }
        const nextAlbums = prev.albums.map((album) =>
          album.id === albumId ? { ...album, isPinned: pinned } : album,
        );
        const nextDetail = { ...prev, albums: sortAlbumsForShelf(nextAlbums) };
        setCachedArtistDetail(prev.id, nextDetail);
        return nextDetail;
      });

    applyPin(nextPinned);
    try {
      const res = await toggleAlbumPinAction({ albumId, isPinned: nextPinned });
      if (!res.ok) {
        applyPin(currentlyPinned);
      }
    } catch {
      applyPin(currentlyPinned);
    }
  };

  const handleSaveCustomUrl = async (albumId: string) => {
    setAlbumUrlError(null);
    try {
      const res = await saveAlbumCustomUrlAction({
        albumId,
        customUrl: albumUrlDraft.trim() || null,
      });
      if (!res.ok) {
        setAlbumUrlError(res.error);
        return;
      }
      setDetail((prev) => {
        if (!prev) {
          return prev;
        }
        const nextDetail = {
          ...prev,
          albums: prev.albums.map((album) =>
            album.id === albumId ? { ...album, customUrl: res.data.customUrl } : album,
          ),
        };
        setCachedArtistDetail(prev.id, nextDetail);
        return nextDetail;
      });
      setEditingAlbumUrlId(null);
    } catch {
      setAlbumUrlError(dict.common.saveError);
    }
  };

  const handleSaveEntrySchedule = async () => {
    if (!entry) {
      return;
    }
    setLiveSaveState("saving");
    setLiveSaveError(null);
    try {
      const res = await updateEntryScheduleAction({
        entryId: entry.id,
        ...(isAdmin
          ? {
              day: dayDraft.trim() || null,
              stage: stageDraft.trim() || null,
              setTime: timeDraft.trim() || null,
            }
          : {}),
        liveRating: liveRatingDraft,
        liveNotes: liveNotesDraft,
      });
      if (!res.ok) {
        setLiveSaveState("error");
        setLiveSaveError(res.error);
        return;
      }
      onEntryUpdated(entry.id, {
        day: res.data.day,
        stage: res.data.stage,
        setTime: res.data.setTime,
        liveRating: res.data.liveRating,
        liveNotes: res.data.liveNotes,
      });
      setLiveSaveState("saved");
      if (activeSummary) {
        void reloadArtistDetail(activeSummary.id);
      }
    } catch {
      setLiveSaveState("error");
      setLiveSaveError(dict.common.saveError);
    }
  };

  const headerLabel = entry
    ? [entry.day ?? dict.common.tba, entry.stage ?? dict.common.tba, entry.setTime]
        .filter(Boolean)
        .join(" · ")
    : dict.drawer.defaultHeader;

  const displayArtist = activeSummary;
  const externalLinks = displayArtist ? getArtistExternalLinks(displayArtist.name) : null;
  const imageSrc = toMediaApiUrl(detail?.imagePath ?? displayArtist?.imagePath);

  const content =
    entry && displayArtist ? (
      <div>
        {entry.artists.length > 1 ? (
          <div
            role="tablist"
            aria-label={dict.drawer.collabTablistAria}
            className="flex border-b border-line"
          >
            {entry.artists.map((artist, index) => {
              const isActive = index === activeArtistIdx;
              return (
                <button
                  key={artist.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveArtistIdx(index)}
                  className={`flex-1 cursor-pointer border-r border-line px-4 py-3 text-left font-mono text-[0.76rem] uppercase transition-colors last:border-r-0 ${
                    isActive
                      ? "bg-acid font-semibold text-acid-ink"
                      : "text-ink-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {artist.name}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-col gap-5 p-4 sm:gap-6 sm:p-6">
          <Artwork
            src={imageSrc}
            alt={displayArtist.name}
            seedText={displayArtist.name}
            variant="artist"
            priority
            className="aspect-[16/8] w-full"
          />

          <div>
            <h2 className="font-display text-[clamp(2rem,4vw,3rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
              {displayArtist.name}
            </h2>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
              <span className="font-mono text-[0.75rem] uppercase text-ink-muted">
                {[
                  detail?.country ?? displayArtist.country,
                  entry.subtitle ?? dict.drawer.artistCardFallback,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => setDisambigOpen(true)}
                  className="cursor-pointer font-mono text-[0.72rem] text-ink-muted underline underline-offset-4 transition-colors hover:text-acid"
                >
                  {dict.drawer.notThisArtist}
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-y border-line py-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="flex flex-wrap gap-1.5">
              {statusLabels.map((item) => {
                const isActive = displayArtist.status === item.value;
                return (
                  <HairlineButton
                    key={item.value}
                    variant={isActive ? "inverted" : "default"}
                    onClick={() => onStatusArtist(displayArtist.id, item.value)}
                  >
                    {item.label}
                  </HairlineButton>
                );
              })}
            </div>
            <RatingControl
              value={displayArtist.rating}
              onRate={(value) => onRateArtist(displayArtist.id, value)}
            />
          </div>

          {externalLinks ? (
            <div className="grid grid-cols-3 border border-line">
              <a
                href={externalLinks.appleMusic}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center border-r border-line px-2 py-3 text-center font-mono text-[0.68rem] uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink sm:p-3 sm:text-[0.74rem] sm:tracking-[0.06em]"
              >
                Apple Music ↗
              </a>
              <a
                href={externalLinks.youtube}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center border-r border-line px-2 py-3 text-center font-mono text-[0.68rem] uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink sm:p-3 sm:text-[0.74rem] sm:tracking-[0.06em]"
              >
                YouTube ↗
              </a>
              <a
                href={externalLinks.youtubeLive}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center px-2 py-3 text-center font-mono text-[0.68rem] uppercase tracking-[0.04em] transition-colors hover:bg-acid hover:font-semibold hover:text-acid-ink sm:p-3 sm:text-[0.74rem] sm:tracking-[0.06em]"
              >
                YouTube Live ↗
              </a>
            </div>
          ) : null}

          <div>
            <div className="mb-2.5 flex items-center justify-between font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              <span>{dict.drawer.personalNotes}</span>
              <span>
                {notesSaveState === "saving"
                  ? dict.common.saving
                  : notesSaveState === "saved"
                    ? dict.common.saved
                    : notesSaveState === "error"
                      ? dict.common.saveError
                      : ""}
              </span>
            </div>
            <textarea
              aria-label={dict.drawer.personalNotes}
              value={notesDraft}
              onChange={(event) => handleNotesChange(event.target.value)}
              onBlur={() => {
                if (debounceRef.current) {
                  clearTimeout(debounceRef.current);
                  debounceRef.current = null;
                }
                void flushNotesSave(displayArtist.id, notesDraft);
              }}
              placeholder={dict.drawer.notesPlaceholder}
              className="min-h-[84px] w-full resize-y border border-line bg-surface p-3 font-serif text-[1.15rem] text-ink placeholder:text-ink-muted focus:border-acid focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              {dict.drawer.biography}
            </div>
            <p className="font-serif text-[1.2rem] leading-[1.42] text-ink">
              {detail?.bio
                ? detail.bio
                : loadingDetail
                  ? dict.drawer.loadingInfo
                  : dict.drawer.noBioYet}
            </p>
          </div>

          <div>
            <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              {dict.drawer.discographyTitle}
            </div>
            {detail && detail.albums.length > 0 ? (
              <div className="flex gap-4 overflow-x-auto pb-2">
                {detail.albums.map((album) => {
                  const albumLinks = getAlbumExternalLinks(displayArtist.name, album.title);
                  const coverSrc = toMediaApiUrl(album.coverPath);
                  return (
                    <div key={album.id} className="flex w-[150px] shrink-0 flex-col gap-2">
                      <div className="relative h-[150px] w-[150px]">
                        <Artwork
                          src={coverSrc}
                          alt={album.title}
                          seedText={`${displayArtist.name}-${album.title}`}
                          variant="album"
                          className="h-[150px] w-[150px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(album.id, album.isPinned)}
                          className={`absolute top-2 right-2 cursor-pointer border px-1.5 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.06em] ${
                            album.isPinned
                              ? "border-acid bg-acid font-semibold text-acid-ink"
                              : "border-[#444] bg-black/85 text-white hover:border-white"
                          }`}
                        >
                          {album.isPinned ? dict.drawer.pinActive : dict.drawer.pinAction}
                        </button>
                      </div>

                      <div className="font-sans text-[0.86rem] font-semibold leading-[1.2]">
                        {album.title}
                      </div>
                      <div className="font-mono text-[0.7rem] text-ink-muted">
                        {[album.releaseYear, album.releaseType].filter(Boolean).join(" · ")}
                      </div>

                      <div className="flex flex-wrap gap-1 font-mono text-[0.66rem] uppercase">
                        <a
                          href={albumLinks.appleMusic}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                        >
                          AM ↗
                        </a>
                        <a
                          href={albumLinks.youtube}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                        >
                          YT ↗
                        </a>
                        {album.customUrl ? (
                          <a
                            href={album.customUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="border border-acid bg-acid px-1.5 py-0.5 font-semibold text-acid-ink"
                          >
                            LINK ↗
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAlbumUrlId(editingAlbumUrlId === album.id ? null : album.id);
                            setAlbumUrlDraft(album.customUrl ?? "");
                            setAlbumUrlError(null);
                          }}
                          className="cursor-pointer border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                        >
                          URL
                        </button>
                      </div>

                      {editingAlbumUrlId === album.id ? (
                        <div className="flex flex-col gap-1 border border-line bg-surface p-2">
                          <input
                            type="url"
                            aria-label="URL"
                            value={albumUrlDraft}
                            onChange={(event) => setAlbumUrlDraft(event.target.value)}
                            placeholder="https://..."
                            className="w-full border border-line bg-bg px-1.5 py-1 font-mono text-[0.68rem] text-ink outline-none"
                          />
                          {albumUrlError ? (
                            <span className="font-mono text-[0.64rem] text-ink-muted">
                              {albumUrlError}
                            </span>
                          ) : null}
                          <HairlineButton
                            variant="acid"
                            onClick={() => void handleSaveCustomUrl(album.id)}
                            className="w-full py-1 text-[0.66rem]"
                          >
                            {dict.common.save}
                          </HairlineButton>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="font-mono text-xs uppercase text-ink-muted">
                {loadingDetail ? dict.drawer.loadingDiscography : dict.drawer.noAlbumsYet}
              </p>
            )}
          </div>

          <div>
            <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              {dict.drawer.currentSetTitle}
            </div>
            <div className="flex flex-col gap-3 border border-line bg-surface p-4">
              {isAdmin ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={dayDraft}
                    onChange={(event) => {
                      setDayDraft(event.target.value);
                      setLiveSaveState("idle");
                    }}
                    placeholder={dict.drawer.dayPlaceholder}
                    aria-label={dict.drawer.dayAria}
                    className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                  />
                  <input
                    type="text"
                    value={stageDraft}
                    onChange={(event) => {
                      setStageDraft(event.target.value);
                      setLiveSaveState("idle");
                    }}
                    placeholder={dict.drawer.stagePlaceholder}
                    aria-label={dict.drawer.stageAria}
                    className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                  />
                  <input
                    type="text"
                    value={timeDraft}
                    onChange={(event) => {
                      setTimeDraft(event.target.value);
                      setLiveSaveState("idle");
                    }}
                    placeholder={dict.drawer.timePlaceholder}
                    aria-label={dict.drawer.timeAria}
                    className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[0.72rem] uppercase text-ink-muted">
                  {dict.drawer.liveRatingLabel}
                </span>
                <RatingControl
                  compact
                  value={liveRatingDraft}
                  onRate={(value) => {
                    setLiveRatingDraft(value);
                    setLiveSaveState("idle");
                  }}
                />
              </div>

              <input
                type="text"
                value={liveNotesDraft}
                onChange={(event) => {
                  setLiveNotesDraft(event.target.value);
                  setLiveSaveState("idle");
                }}
                placeholder={dict.drawer.liveNotesPlaceholder}
                aria-label={dict.drawer.liveNotesAria}
                className="border border-line bg-bg px-3 py-2 font-serif text-base text-ink outline-none focus:border-acid"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[0.7rem] uppercase text-ink-muted">
                  {liveSaveState === "saving"
                    ? dict.common.saving
                    : liveSaveState === "saved"
                      ? dict.drawer.setSaved
                      : liveSaveState === "error"
                        ? (liveSaveError ?? dict.common.saveError)
                        : ""}
                </span>
                <HairlineButton
                  variant="acid"
                  disabled={liveSaveState === "saving"}
                  onClick={() => void handleSaveEntrySchedule()}
                >
                  {dict.drawer.saveSet}
                </HairlineButton>
              </div>
            </div>
          </div>

          {detail && detail.friendReviews.length > 0 ? (
            <div>
              <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
                {dict.drawer.friendReviewsTitle}
              </div>
              <ul className="border border-line bg-surface">
                {detail.friendReviews.map((review) => (
                  <li key={review.userId} className="border-b border-line p-3.5 last:border-b-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/u/${encodeURIComponent(review.username)}`}
                        onClick={onClose}
                        className="flex min-w-0 items-center gap-2.5 hover:underline"
                      >
                        <UserAvatar
                          avatarPath={review.avatarPath}
                          username={review.username}
                          displayName={review.displayName}
                          size="sm"
                        />
                        <span className="truncate font-mono text-xs font-semibold text-ink">
                          @{review.username}
                        </span>
                      </Link>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {review.rating !== null ? (
                          <span
                            className={`border px-2 py-0.5 font-mono text-[0.68rem] uppercase ${
                              review.rating >= 4
                                ? "border-acid bg-acid font-semibold text-acid-ink"
                                : "border-line text-ink"
                            }`}
                          >
                            {dict.drawer.friendStudioBadge(review.rating)}
                          </span>
                        ) : null}
                        {review.liveRating !== null ? (
                          <span
                            className={`border px-2 py-0.5 font-mono text-[0.68rem] uppercase ${
                              review.liveRating >= 4
                                ? "border-acid bg-acid font-semibold text-acid-ink"
                                : "border-line text-ink"
                            }`}
                          >
                            {dict.drawer.liveBadge(review.liveRating)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              {dict.drawer.festivalHistoryTitle}
            </div>
            <div className="border-t border-line">
              {(detail?.festivals ?? []).map((appearance) => {
                const rowContent = (
                  <>
                    <span>
                      {appearance.festivalName} {appearance.festivalYear}
                      {appearance.day ? ` · ${appearance.day}` : ""}
                      {appearance.stage ? ` · ${appearance.stage}` : ""}
                    </span>
                    {appearance.liveRating ? (
                      <span className="border border-acid bg-acid px-2 py-0.5 text-[0.7rem] font-semibold text-acid-ink">
                        {dict.drawer.liveBadge(appearance.liveRating)}
                      </span>
                    ) : null}
                  </>
                );

                return appearance.festivalBrandSlug ? (
                  <Link
                    key={appearance.entryId}
                    href={festivalCartelPath({
                      brandSlug: appearance.festivalBrandSlug,
                      year: appearance.festivalYear,
                    })}
                    onClick={onClose}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 font-mono text-[0.76rem] transition-colors hover:text-acid"
                  >
                    {rowContent}
                  </Link>
                ) : (
                  <div
                    key={appearance.entryId}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 font-mono text-[0.76rem]"
                  >
                    {rowContent}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      {mode === "inline" ? (
        entry ? (
          <aside
            aria-label={
              displayArtist ? dict.drawer.artistAria(displayArtist.name) : dict.drawer.defaultAria
            }
            className="sticky top-[calc(var(--kue-sticky-top)+50px)] flex h-[calc(100dvh-var(--kue-sticky-top)-50px)] flex-col border-l border-line bg-bg"
          >
            <div className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-line px-4">
              <span className="truncate font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ink-muted">
                {headerLabel}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer border border-line px-2.5 py-1 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
              >
                {dict.common.close}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{content}</div>
          </aside>
        ) : null
      ) : (
        <Drawer
          open={entry !== null}
          onClose={onClose}
          headerLabel={headerLabel}
          ariaLabel={
            displayArtist ? dict.drawer.artistAria(displayArtist.name) : dict.drawer.defaultAria
          }
        >
          {content}
        </Drawer>
      )}

      {isAdmin && displayArtist && disambigOpen ? (
        <DisambiguateModal
          open={disambigOpen}
          onClose={() => setDisambigOpen(false)}
          artistId={displayArtist.id}
          artistName={displayArtist.name}
          onDisambiguated={() => {
            void reloadArtistDetail(displayArtist.id);
          }}
        />
      ) : null}
    </>
  );
}
