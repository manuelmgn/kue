"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { saveArtistNotesAction, toggleAlbumPinAction } from "@/actions/artist-actions";
import {
  adminUpdateEntryArtistsAction,
  getEntryDetailAction,
  saveEntryPreNotesAction,
  updateEntryScheduleAction,
} from "@/actions/entry-actions";
import { ArtistPhotoAdminControls } from "@/components/features/ArtistPhotoAdminControls";
import { useMusicServices } from "@/components/features/MusicServicesContext";
import type { AlbumDTO, EntryDetailDTO, LineupEntryDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { CollaborationArtwork } from "@/components/ui/CollaborationArtwork";
import { Drawer } from "@/components/ui/Drawer";
import {
  AmazonMusicShortLabel,
  AppleMusicShortLabel,
  ExternalMusicLinks,
  QobuzShortLabel,
  SpotifyShortLabel,
  YouTubeShortLabel,
} from "@/components/ui/ExternalMusicLinks";
import { TextArea } from "@/components/ui/FormPrimitives";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { RatingControl } from "@/components/ui/RatingControl";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useDebouncedSave } from "@/components/ui/useDebouncedSave";
import { billingNameIncludesAllArtists } from "@/domain/artist-matching";
import {
  areSlotListsEqual,
  type EntryScheduleSlot,
  formatEntryScheduleSummary,
  formatSlotLabel,
  parseEntrySlots,
  serializeEntrySlots,
} from "@/domain/entry-slots";
import { getAlbumExternalLinks } from "@/domain/external-links";
import { parseRawLineup } from "@/domain/lineup-parser";
import { toMediaApiUrl } from "@/domain/media-url";
import { getAlbumServicesFromSelection, MUSIC_SERVICE_LABELS } from "@/domain/music-services";
import { isOnline, queueEntryMutation } from "@/domain/offline-queue";
import { sortAlbumsForShelf } from "@/domain/rating";
import type { ArtistStatus } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

const DisambiguateModal = dynamic(() =>
  import("@/components/features/DisambiguateModal").then((mod) => mod.DisambiguateModal),
);

interface ArtistDrawerProps {
  entry: LineupEntryDTO | null;
  mode?: "drawer" | "inline";
  isAdmin?: boolean;
  isPastFestival?: boolean;
  isInMyFestivals?: boolean;
  onAddFestival?: () => void | Promise<void>;
  addingFestival?: boolean;
  onClose: () => void;
  onRateArtist: (artistId: string, rating: number | null) => void;
  onNotesSaved: (artistId: string, notes: string) => void;
  onRateEntry: (entryId: string, rating: number | null) => void;
  onStatusEntry: (entryId: string, status: ArtistStatus) => void;
  onPreNotesSaved: (entryId: string, notes: string) => void;
  onEntryUpdated: (
    entryId: string,
    patch: {
      day: string | null;
      stage: string | null;
      setTime: string | null;
      slots: EntryScheduleSlot[];
      liveRating: number | null;
      liveNotes: string;
    },
  ) => void;
  onEntryArtistsSaved?: () => void;
  onPrevEntry?: () => void;
  onNextEntry?: () => void;
  hasPrevEntry?: boolean;
  hasNextEntry?: boolean;
  entryPositionLabel?: string | null;
}

export function ArtistDrawer({
  entry,
  mode = "drawer",
  isAdmin = false,
  isPastFestival,
  isInMyFestivals,
  onAddFestival,
  addingFestival = false,
  onClose,
  onRateArtist,
  onNotesSaved,
  onRateEntry,
  onStatusEntry,
  onPreNotesSaved,
  onEntryUpdated,
  onEntryArtistsSaved,
  onPrevEntry,
  onNextEntry,
  hasPrevEntry = false,
  hasNextEntry = false,
  entryPositionLabel = null,
}: ArtistDrawerProps) {
  const { dict } = useI18n();
  const { services: activeMusicServices } = useMusicServices();
  const activeAlbumServices = getAlbumServicesFromSelection(activeMusicServices);

  const statusLabels: Array<{ value: ArtistStatus; label: string }> = [
    { value: "PENDING", label: dict.drawer.statusPending },
    { value: "LISTENING", label: dict.drawer.statusListening },
    { value: "RATED", label: dict.drawer.statusRated },
  ];

  const [detail, setDetail] = useState<EntryDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [artistNotesDraft, setArtistNotesDraft] = useState<Record<string, string>>({});
  const [artistNotesState, setArtistNotesState] = useState<
    Record<string, "idle" | "saving" | "saved" | "error">
  >({});
  const [disambigArtist, setDisambigArtist] = useState<{ id: string; name: string } | null>(null);

  // Inline schedule / live rating state for current festival entry
  const [slotsDraft, setSlotsDraft] = useState<
    Array<{ id: string; day: string; stage: string; setTime: string }>
  >([{ id: "slot-0", day: "", stage: "", setTime: "" }]);
  const [liveRatingDraft, setLiveRatingDraft] = useState<number | null>(null);
  const [liveNotesDraft, setLiveNotesDraft] = useState("");
  const [liveSaveState, setLiveSaveState] = useState<
    "idle" | "saving" | "saved" | "queued" | "error"
  >("idle");
  const [liveSaveError, setLiveSaveError] = useState<string | null>(null);

  // Admin: edit linked artists
  const [editingArtists, setEditingArtists] = useState(false);
  const [billingNameDraft, setBillingNameDraft] = useState("");
  const [subtitleDraft, setSubtitleDraft] = useState("");
  const [artistsCsvDraft, setArtistsCsvDraft] = useState("");
  const [savingArtists, setSavingArtists] = useState(false);
  const [artistsError, setArtistsError] = useState<string | null>(null);

  const liveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveSaveSeqRef = useRef(0);
  const liveSavedRef = useRef<{
    slots: EntryScheduleSlot[];
    liveRating: number | null;
    liveNotes: string;
  }>({
    slots: entry
      ? parseEntrySlots(entry.slots, {
          day: entry.day,
          stage: entry.stage,
          setTime: entry.setTime,
        })
      : [],
    liveRating: entry?.liveRating ?? null,
    liveNotes: entry?.liveNotes ?? "",
  });
  const artistNotesSavedRef = useRef<Record<string, string>>({});
  const artistDebounceRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const detailCacheRef = useRef<Map<string, { data: EntryDetailDTO; expiresAt: number }>>(
    new Map(),
  );
  const activeEntryIdRef = useRef<string | null>(entry?.id ?? null);
  activeEntryIdRef.current = entry?.id ?? null;

  const entryId = entry?.id ?? null;
  const entryLiveRating = entry?.liveRating ?? null;

  const setCachedDetail = (id: string, data: EntryDetailDTO | null) => {
    if (!data) {
      detailCacheRef.current.delete(id);
      return;
    }
    if (detailCacheRef.current.size > 120 && !detailCacheRef.current.has(id)) {
      const oldest = detailCacheRef.current.keys().next().value;
      if (oldest) detailCacheRef.current.delete(oldest);
    }
    detailCacheRef.current.set(id, { data, expiresAt: Date.now() + 60_000 });
  };

  const loadDetail = async (id: string, force = false) => {
    if (!force) {
      const cached = detailCacheRef.current.get(id);
      if (cached && cached.expiresAt > Date.now()) {
        setDetail(cached.data);
        setLoadingDetail(false);
        return;
      }
      if (cached) {
        detailCacheRef.current.delete(id);
      }
    } else {
      detailCacheRef.current.delete(id);
    }
    setLoadingDetail(true);
    try {
      const data = await getEntryDetailAction(id);
      if (data) {
        setCachedDetail(id, data as EntryDetailDTO);
      } else {
        setCachedDetail(id, null);
      }
      if (activeEntryIdRef.current === id) {
        setDetail((data as EntryDetailDTO | null) ?? null);
      }
    } catch {
      // Keep previous detail on transient fetch failure
    } finally {
      if (activeEntryIdRef.current === id) {
        setLoadingDetail(false);
      }
    }
  };

  // Reset state only when switching to a different lineup entry.
  // biome-ignore lint/correctness/useExhaustiveDependencies: entry detail is refetched by entryId only
  useEffect(() => {
    if (liveDebounceRef.current) {
      clearTimeout(liveDebounceRef.current);
      liveDebounceRef.current = null;
    }
    for (const timeout of artistDebounceRef.current.values()) {
      clearTimeout(timeout);
    }
    artistDebounceRef.current.clear();

    setDisambigArtist(null);
    setEditingArtists(false);
    setArtistsError(null);
    if (entryId === null) {
      setDetail(null);
      return;
    }
    const initialSlots = entry
      ? parseEntrySlots(entry.slots, {
          day: entry.day,
          stage: entry.stage,
          setTime: entry.setTime,
        })
      : [];
    setSlotsDraft(
      initialSlots.length > 0
        ? initialSlots.map((slot, idx) => ({
            id: `slot-${idx}`,
            day: slot.day ?? "",
            stage: slot.stage ?? "",
            setTime: slot.setTime ?? "",
          }))
        : [{ id: "slot-0", day: "", stage: "", setTime: "" }],
    );
    setLiveRatingDraft(entry?.liveRating ?? null);
    setLiveNotesDraft(entry?.liveNotes ?? "");
    liveSavedRef.current = {
      slots: initialSlots,
      liveRating: entry?.liveRating ?? null,
      liveNotes: entry?.liveNotes ?? "",
    };
    setLiveSaveState("idle");
    setLiveSaveError(null);
    setArtistNotesDraft({});
    setArtistNotesState({});
    artistNotesSavedRef.current = {};
    setDetail(null);
    void loadDetail(entryId);
    return () => {
      if (liveDebounceRef.current) {
        clearTimeout(liveDebounceRef.current);
        liveDebounceRef.current = null;
      }
      for (const timeout of artistDebounceRef.current.values()) {
        clearTimeout(timeout);
      }
      artistDebounceRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId]);

  // Seed artist notes from fetched detail.
  useEffect(() => {
    if (!detail) return;
    setArtistNotesDraft((prev) => {
      const next = { ...prev };
      for (const artist of detail.artists) {
        if (next[artist.id] === undefined) {
          next[artist.id] = artist.notes;
        }
        if (artistNotesSavedRef.current[artist.id] === undefined) {
          artistNotesSavedRef.current[artist.id] = artist.notes;
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  // Sync external live-rating updates (e.g. quick-rating from index while inline pane is open)
  // without clobbering in-progress draft edits or the autosave status indicator.
  useEffect(() => {
    if (!entryId) return;
    if (entryLiveRating !== liveSavedRef.current.liveRating) {
      liveSavedRef.current = { ...liveSavedRef.current, liveRating: entryLiveRating };
      setLiveRatingDraft(entryLiveRating);
    }
  }, [entryId, entryLiveRating]);

  const updateAlbumInDetail = (albumId: string, patch: Partial<AlbumDTO>) => {
    setDetail((prev) => {
      if (!prev) return prev;
      const mapAlbums = (albums: AlbumDTO[]) =>
        albums.map((album) => (album.id === albumId ? { ...album, ...patch } : album));
      const next: EntryDetailDTO = {
        ...prev,
        jointAlbums: mapAlbums(prev.jointAlbums),
        individualShelves: prev.individualShelves.map((shelf) => ({
          ...shelf,
          albums: mapAlbums(shelf.albums),
        })),
        artists: prev.artists.map((artist) => ({
          ...artist,
          albums: mapAlbums(artist.albums),
        })),
      };
      setCachedDetail(prev.id, next);
      return next;
    });
  };

  const handleTogglePin = async (albumId: string, currentlyPinned: boolean) => {
    const nextPinned = !currentlyPinned;
    updateAlbumInDetail(albumId, { isPinned: nextPinned });
    setDetail((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        jointAlbums: sortAlbumsForShelf(prev.jointAlbums),
        individualShelves: prev.individualShelves.map((shelf) => ({
          ...shelf,
          albums: sortAlbumsForShelf(shelf.albums),
        })),
        artists: prev.artists.map((artist) => ({
          ...artist,
          albums: sortAlbumsForShelf(artist.albums),
        })),
      };
      setCachedDetail(prev.id, next);
      return next;
    });
    try {
      const res = await toggleAlbumPinAction({ albumId, isPinned: nextPinned });
      if (!res.ok) {
        updateAlbumInDetail(albumId, { isPinned: currentlyPinned });
      }
    } catch {
      updateAlbumInDetail(albumId, { isPinned: currentlyPinned });
    }
  };

  const {
    draft: preNotesDraft,
    saveState: preNotesState,
    handleChange: handlePreNotesChange,
    flush: flushPreNotes,
  } = useDebouncedSave({
    resetKey: entryId,
    initialValue: entry?.preNotes ?? "",
    delayMs: 600,
    onSave: async (text) => {
      if (!entryId) {
        return "error";
      }
      const targetEntryId = entryId;
      const commitPreNotes = (savedText: string, queued: boolean) => {
        setDetail((prev) => {
          if (!prev) return prev;
          const next = { ...prev, preNotes: savedText };
          setCachedDetail(prev.id, next);
          return next;
        });
        onPreNotesSaved(targetEntryId, savedText);
        return queued ? ("queued" as const) : ("saved" as const);
      };

      if (!isOnline()) {
        const queued = await queueEntryMutation({ entryId: targetEntryId, preNotes: text });
        return queued ? commitPreNotes(text, true) : "error";
      }

      try {
        const res = await saveEntryPreNotesAction({ entryId: targetEntryId, preNotes: text });
        if (!res.ok) {
          return "error";
        }
        return commitPreNotes(res.data.preNotes, false);
      } catch {
        const queued = await queueEntryMutation({ entryId: targetEntryId, preNotes: text });
        return queued ? commitPreNotes(text, true) : "error";
      }
    },
  });

  const flushArtistNotes = async (artistId: string, text: string) => {
    if (text === artistNotesSavedRef.current[artistId]) {
      return;
    }
    setArtistNotesState((prev) => ({ ...prev, [artistId]: "saving" }));
    try {
      const res = await saveArtistNotesAction({ artistId, notes: text });
      if (!res.ok) {
        setArtistNotesState((prev) => ({ ...prev, [artistId]: "error" }));
        return;
      }
      artistNotesSavedRef.current[artistId] = res.data.notes;
      setDetail((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          artists: prev.artists.map((artist) =>
            artist.id === artistId ? { ...artist, notes: res.data.notes } : artist,
          ),
        };
        setCachedDetail(prev.id, next);
        return next;
      });
      onNotesSaved(artistId, res.data.notes);
      setArtistNotesState((prev) => ({ ...prev, [artistId]: "saved" }));
    } catch {
      setArtistNotesState((prev) => ({ ...prev, [artistId]: "error" }));
    }
  };

  const handleArtistNotesChange = (artistId: string, value: string) => {
    setArtistNotesDraft((prev) => ({ ...prev, [artistId]: value }));
    setArtistNotesState((prev) => ({ ...prev, [artistId]: "idle" }));
    const existing = artistDebounceRef.current.get(artistId);
    if (existing) {
      clearTimeout(existing);
    }
    const timeout = setTimeout(() => {
      artistDebounceRef.current.delete(artistId);
      void flushArtistNotes(artistId, value);
    }, 600);
    artistDebounceRef.current.set(artistId, timeout);
  };

  const flushLiveReview = async (next: {
    slots: Array<{ day: string; stage: string; setTime: string }>;
    liveRating: number | null;
    liveNotes: string;
  }) => {
    if (!entryId) {
      return;
    }
    const serialized = serializeEntrySlots(next.slots);
    const saved = liveSavedRef.current;
    const scheduleChanged = isAdmin && !areSlotListsEqual(serialized.slots, saved.slots);
    const liveChanged = next.liveRating !== saved.liveRating || next.liveNotes !== saved.liveNotes;
    if (!scheduleChanged && !liveChanged) {
      return;
    }

    const targetEntryId = entryId;
    const seq = ++liveSaveSeqRef.current;
    setLiveSaveState("saving");
    setLiveSaveError(null);

    const commitLiveReview = (
      patch: {
        day: string | null;
        stage: string | null;
        setTime: string | null;
        slots: EntryScheduleSlot[];
        liveRating: number | null;
        liveNotes: string;
      },
      queued: boolean,
    ) => {
      if (activeEntryIdRef.current === targetEntryId) {
        liveSavedRef.current = {
          slots: patch.slots,
          liveRating: patch.liveRating,
          liveNotes: patch.liveNotes,
        };
      }
      onEntryUpdated(targetEntryId, {
        day: patch.day,
        stage: patch.stage,
        setTime: patch.setTime,
        slots: patch.slots,
        liveRating: patch.liveRating,
        liveNotes: patch.liveNotes,
      });
      setDetail((prev) => {
        if (!prev || prev.id !== targetEntryId) return prev;
        const updatedDetail = {
          ...prev,
          day: patch.day,
          stage: patch.stage,
          setTime: patch.setTime,
          slots: patch.slots,
          liveRating: patch.liveRating,
          liveNotes: patch.liveNotes,
        };
        setCachedDetail(prev.id, updatedDetail);
        return updatedDetail;
      });
      if (activeEntryIdRef.current === targetEntryId && liveSaveSeqRef.current === seq) {
        setLiveSaveState(queued ? "queued" : "saved");
      }
    };

    const queueLocally = async () => {
      if (!liveChanged) {
        if (activeEntryIdRef.current === targetEntryId && liveSaveSeqRef.current === seq) {
          setLiveSaveState("error");
          setLiveSaveError(dict.common.saveError);
        }
        return;
      }
      const queued = await queueEntryMutation({
        entryId: targetEntryId,
        liveRating: next.liveRating,
        liveNotes: next.liveNotes,
      });
      if (!queued) {
        if (activeEntryIdRef.current === targetEntryId && liveSaveSeqRef.current === seq) {
          setLiveSaveState("error");
          setLiveSaveError(dict.common.saveError);
        }
        return;
      }
      // Shared schedule edits require an admin connection; keep the last saved
      // schedule locally and only queue the private live review.
      const savedPrimary = saved.slots[0] ?? { day: null, stage: null, setTime: null };
      commitLiveReview(
        {
          day: savedPrimary.day,
          stage: savedPrimary.stage,
          setTime: savedPrimary.setTime,
          slots: saved.slots,
          liveRating: next.liveRating,
          liveNotes: next.liveNotes,
        },
        true,
      );
    };

    if (!isOnline()) {
      await queueLocally();
      return;
    }

    try {
      const res = await updateEntryScheduleAction({
        entryId: targetEntryId,
        ...(isAdmin
          ? {
              day: serialized.day,
              stage: serialized.stage,
              setTime: serialized.setTime,
              slots: serialized.slots,
            }
          : {}),
        liveRating: next.liveRating,
        liveNotes: next.liveNotes,
      });
      if (!res.ok) {
        if (activeEntryIdRef.current === targetEntryId && liveSaveSeqRef.current === seq) {
          setLiveSaveState("error");
          setLiveSaveError(res.error);
        }
        return;
      }
      commitLiveReview(res.data, false);
    } catch {
      await queueLocally();
    }
  };

  const scheduleLiveAutosave = (next: {
    slots: Array<{ day: string; stage: string; setTime: string }>;
    liveRating: number | null;
    liveNotes: string;
  }) => {
    setLiveSaveState("idle");
    setLiveSaveError(null);
    if (liveDebounceRef.current) {
      clearTimeout(liveDebounceRef.current);
    }
    liveDebounceRef.current = setTimeout(() => {
      liveDebounceRef.current = null;
      void flushLiveReview(next);
    }, 600);
  };

  const flushLiveOnBlur = () => {
    if (liveDebounceRef.current) {
      clearTimeout(liveDebounceRef.current);
      liveDebounceRef.current = null;
    }
    void flushLiveReview({
      slots: slotsDraft,
      liveRating: liveRatingDraft,
      liveNotes: liveNotesDraft,
    });
  };

  const openArtistEditor = () => {
    if (!entry) return;
    setEditingArtists(true);
    setArtistsError(null);
    setBillingNameDraft(entry.billingName);
    setSubtitleDraft(entry.subtitle ?? "");
    setArtistsCsvDraft(entry.artists.map((artist) => artist.name).join(", "));
  };

  const handleReparseArtists = () => {
    const parsed = parseRawLineup(billingNameDraft);
    const first = parsed[0];
    if (first && first.artistNames.length > 0) {
      setArtistsCsvDraft(first.artistNames.join(", "));
    }
  };

  const handleSaveArtists = async () => {
    if (!entry) return;
    const artistNames = artistsCsvDraft
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    if (artistNames.length === 0) {
      setArtistsError(dict.manage.linkedArtists);
      return;
    }
    setSavingArtists(true);
    setArtistsError(null);
    try {
      const res = await adminUpdateEntryArtistsAction({
        entryId: entry.id,
        billingName: billingNameDraft.trim() || entry.billingName,
        subtitle: subtitleDraft.trim() || null,
        artistNames,
      });
      if (!res.ok) {
        setArtistsError(res.error);
        return;
      }
      setEditingArtists(false);
      await loadDetail(entry.id, true);
      onEntryArtistsSaved?.();
    } catch {
      setArtistsError(dict.common.unexpectedError);
    } finally {
      setSavingArtists(false);
    }
  };

  const resolvedEntrySlots = entry
    ? parseEntrySlots(detail?.slots ?? entry.slots, {
        day: entry.day,
        stage: entry.stage,
        setTime: entry.setTime,
      })
    : [];

  const headerLabel = entry
    ? resolvedEntrySlots.length > 1
      ? `${dict.workspace.setsBadge(resolvedEntrySlots.length)} · ${formatEntryScheduleSummary(
          { day: entry.day, stage: entry.stage, setTime: entry.setTime, slots: resolvedEntrySlots },
          dict.common.tba,
        )}`
      : [entry.day ?? dict.common.tba, entry.stage ?? dict.common.tba, entry.setTime]
          .filter(Boolean)
          .join(" · ")
    : dict.drawer.defaultHeader;

  const isCollaboration = (entry?.artists.length ?? 0) > 1;
  const primaryArtist = entry?.artists[0] ?? null;
  const heroImage = toMediaApiUrl(
    detail?.artists.find((artist) => artist.id === primaryArtist?.id)?.imagePath ??
      primaryArtist?.imagePath,
  );

  const renderShelf = (
    title: string,
    albums: AlbumDTO[],
    shelfArtistName: string,
    showCredit = false,
  ) => {
    if (albums.length === 0) {
      return null;
    }
    return (
      <div>
        <div className="mb-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
          {title}
        </div>
        <div className="flex gap-4 overflow-x-auto pb-2">
          {albums.map((album) => {
            const linkArtistName = album.artistCredit?.trim() || shelfArtistName;
            const albumLinks = getAlbumExternalLinks(linkArtistName, album.title, {
              albumMbid: album.mbid,
            });
            const coverSrc = toMediaApiUrl(album.coverPath);
            return (
              <div key={album.id} className="flex w-[150px] shrink-0 flex-col gap-2">
                <div className="relative h-[150px] w-[150px]">
                  <Artwork
                    src={coverSrc}
                    alt={album.title}
                    seedText={`${linkArtistName}-${album.title}`}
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
                {showCredit && album.artistCredit ? (
                  <div className="truncate font-mono text-[0.64rem] text-ink-muted">
                    {album.artistCredit}
                  </div>
                ) : null}
                <div className="font-mono text-[0.7rem] text-ink-muted">
                  {[album.releaseYear, album.releaseType].filter(Boolean).join(" · ")}
                </div>

                {activeAlbumServices.length === 5 ? (
                  <div className="flex flex-col gap-1 font-mono text-[0.66rem] uppercase">
                    <div className="grid grid-cols-3 gap-1">
                      {activeAlbumServices.slice(0, 3).map((serviceId) => (
                        <a
                          key={serviceId}
                          href={albumLinks[serviceId]}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={MUSIC_SERVICE_LABELS[serviceId]}
                          className="inline-flex items-center justify-center border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                        >
                          {serviceId === "appleMusic" ? (
                            <AppleMusicShortLabel />
                          ) : serviceId === "spotify" ? (
                            <SpotifyShortLabel />
                          ) : serviceId === "qobuz" ? (
                            <QobuzShortLabel />
                          ) : serviceId === "amazonMusic" ? (
                            <AmazonMusicShortLabel />
                          ) : (
                            <YouTubeShortLabel />
                          )}
                        </a>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {activeAlbumServices.slice(3, 5).map((serviceId) => (
                        <a
                          key={serviceId}
                          href={albumLinks[serviceId]}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={MUSIC_SERVICE_LABELS[serviceId]}
                          className="inline-flex items-center justify-center border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                        >
                          {serviceId === "appleMusic" ? (
                            <AppleMusicShortLabel />
                          ) : serviceId === "spotify" ? (
                            <SpotifyShortLabel />
                          ) : serviceId === "qobuz" ? (
                            <QobuzShortLabel />
                          ) : serviceId === "amazonMusic" ? (
                            <AmazonMusicShortLabel />
                          ) : (
                            <YouTubeShortLabel />
                          )}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : activeAlbumServices.length > 0 ? (
                  <div
                    className={`grid gap-1 font-mono text-[0.66rem] uppercase ${
                      activeAlbumServices.length === 1
                        ? "grid-cols-1"
                        : activeAlbumServices.length === 3
                          ? "grid-cols-3"
                          : "grid-cols-2"
                    }`}
                  >
                    {activeAlbumServices.map((serviceId) => (
                      <a
                        key={serviceId}
                        href={albumLinks[serviceId]}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={MUSIC_SERVICE_LABELS[serviceId]}
                        className="inline-flex items-center justify-center border border-line px-1.5 py-0.5 text-ink-muted hover:border-ink hover:text-ink"
                      >
                        {serviceId === "appleMusic" ? (
                          <AppleMusicShortLabel />
                        ) : serviceId === "spotify" ? (
                          <SpotifyShortLabel />
                        ) : serviceId === "qobuz" ? (
                          <QobuzShortLabel />
                        ) : serviceId === "amazonMusic" ? (
                          <AmazonMusicShortLabel />
                        ) : (
                          <YouTubeShortLabel />
                        )}
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const isPast = isPastFestival ?? entry?.isFestivalPast ?? detail?.isFestivalPast ?? false;
  const canRatePerformance = isInMyFestivals ?? detail?.isInMyFestivals ?? true;
  const hasPreContent = Boolean(
    entry && (entry.preRating !== null || entry.preNotes.trim().length > 0),
  );

  const updateSlotDraftField = (
    slotIdx: number,
    field: "day" | "stage" | "setTime",
    value: string,
  ) => {
    const nextSlots = slotsDraft.map((slot, index) =>
      index === slotIdx ? { ...slot, [field]: value } : slot,
    );
    setSlotsDraft(nextSlots);
    scheduleLiveAutosave({
      slots: nextSlots,
      liveRating: liveRatingDraft,
      liveNotes: liveNotesDraft,
    });
  };

  const handleAddSlotDraft = () => {
    setSlotsDraft((prev) => [
      ...prev,
      { id: `slot-${Date.now()}-${prev.length}`, day: "", stage: "", setTime: "" },
    ]);
  };

  const handleRemoveSlotDraft = (slotIdx: number) => {
    const remaining = slotsDraft.filter((_, index) => index !== slotIdx);
    const nextSlots =
      remaining.length > 0
        ? remaining
        : [{ id: `slot-${Date.now()}-0`, day: "", stage: "", setTime: "" }];
    setSlotsDraft(nextSlots);
    if (liveDebounceRef.current) {
      clearTimeout(liveDebounceRef.current);
      liveDebounceRef.current = null;
    }
    void flushLiveReview({
      slots: nextSlots,
      liveRating: liveRatingDraft,
      liveNotes: liveNotesDraft,
    });
  };

  const postFestivalBody = (
    <div className="flex flex-col gap-3 border-t border-line bg-surface p-4">
      {isAdmin ? (
        <div className="flex flex-col gap-2">
          {slotsDraft.map((slot, slotIdx) => (
            <div key={slot.id} className="flex items-center gap-2">
              <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={slot.day}
                  onChange={(event) => updateSlotDraftField(slotIdx, "day", event.target.value)}
                  onBlur={flushLiveOnBlur}
                  placeholder={dict.drawer.dayPlaceholder}
                  aria-label={dict.drawer.dayAria}
                  className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                />
                <input
                  type="text"
                  value={slot.stage}
                  onChange={(event) => updateSlotDraftField(slotIdx, "stage", event.target.value)}
                  onBlur={flushLiveOnBlur}
                  placeholder={dict.drawer.stagePlaceholder}
                  aria-label={dict.drawer.stageAria}
                  className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                />
                <input
                  type="text"
                  value={slot.setTime}
                  onChange={(event) => updateSlotDraftField(slotIdx, "setTime", event.target.value)}
                  onBlur={flushLiveOnBlur}
                  placeholder={dict.drawer.timePlaceholder}
                  aria-label={dict.drawer.timeAria}
                  className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink outline-none focus:border-acid"
                />
              </div>
              {slotsDraft.length > 1 ? (
                <button
                  type="button"
                  onClick={() => handleRemoveSlotDraft(slotIdx)}
                  aria-label={dict.drawer.removeSlotAria(slotIdx + 1)}
                  className="shrink-0 cursor-pointer border border-line px-2 py-2 font-mono text-xs text-ink-muted transition-colors hover:border-ink hover:text-ink"
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}
          <div>
            <button
              type="button"
              onClick={handleAddSlotDraft}
              className="cursor-pointer font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted underline underline-offset-4 hover:text-ink"
            >
              {dict.drawer.addSlot}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 font-mono text-[0.72rem] uppercase text-ink-muted">
          <span>{dict.drawer.liveRatingLabel}</span>
          <span className="text-[0.7rem]">
            {liveSaveState === "saving"
              ? dict.common.saving
              : liveSaveState === "saved"
                ? dict.common.saved
                : liveSaveState === "queued"
                  ? dict.pwa.changeQueued
                  : liveSaveState === "error"
                    ? (liveSaveError ?? dict.common.saveError)
                    : ""}
          </span>
        </div>
        <div className="flex justify-end">
          <RatingControl
            value={liveRatingDraft}
            onRate={(value) => {
              setLiveRatingDraft(value);
              if (liveDebounceRef.current) {
                clearTimeout(liveDebounceRef.current);
                liveDebounceRef.current = null;
              }
              void flushLiveReview({
                slots: slotsDraft,
                liveRating: value,
                liveNotes: liveNotesDraft,
              });
            }}
          />
        </div>
      </div>

      <textarea
        value={liveNotesDraft}
        onChange={(event) => {
          const value = event.target.value;
          setLiveNotesDraft(value);
          scheduleLiveAutosave({
            slots: slotsDraft,
            liveRating: liveRatingDraft,
            liveNotes: value,
          });
        }}
        onBlur={flushLiveOnBlur}
        placeholder={dict.drawer.liveNotesPlaceholder}
        aria-label={dict.drawer.liveNotesAria}
        className="min-h-[76px] w-full resize-y border border-line bg-bg p-3 font-serif text-base text-ink placeholder:text-ink-muted outline-none focus:border-acid"
      />
    </div>
  );

  const content =
    entry && primaryArtist ? (
      <div>
        {/* Hero */}
        <div className="border-b border-line">
          {isCollaboration ? (
            <CollaborationArtwork
              priority
              artists={entry.artists.map((artist) => ({
                id: artist.id,
                name: artist.name,
                imagePath:
                  detail?.artists.find((item) => item.id === artist.id)?.imagePath ??
                  artist.imagePath,
              }))}
            />
          ) : (
            <Artwork
              src={heroImage}
              alt={entry.billingName}
              seedText={entry.billingName}
              variant="artist"
              priority
              className="aspect-[16/8] w-full"
            />
          )}

          <div className="p-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-1.5">
              {isCollaboration ? (
                <div className="mb-2 inline-flex border border-line px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                  {dict.drawer.jointBadge}
                </div>
              ) : null}
              {resolvedEntrySlots.length > 1 ? (
                <div className="mb-2 inline-flex border border-acid/60 bg-surface px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-ink">
                  {dict.workspace.setsBadge(resolvedEntrySlots.length)}
                </div>
              ) : null}
            </div>
            <h2 className="font-display text-[clamp(2rem,4vw,3rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
              {entry.billingName}
            </h2>
            {resolvedEntrySlots.length > 1 ? (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={dict.drawer.scheduleTitle}>
                {resolvedEntrySlots.map((slot, idx) => (
                  <li
                    key={`${slot.day ?? ""}|${slot.stage ?? ""}|${slot.setTime ?? ""}`}
                    className="border border-line bg-surface px-2 py-1 font-mono text-[0.68rem] uppercase tracking-[0.05em] text-ink"
                  >
                    <span className="mr-1.5 text-ink-muted">
                      {dict.workspace.setNumberBadge(idx + 1, resolvedEntrySlots.length)}
                    </span>
                    {formatSlotLabel(slot, { tbaLabel: dict.common.tba })}
                  </li>
                ))}
              </ul>
            ) : null}
            {(() => {
              const showCollabArtists =
                isCollaboration &&
                !billingNameIncludesAllArtists(
                  entry.billingName,
                  entry.artists.map((artist) => artist.name),
                );
              const subtitleText = isCollaboration
                ? [
                    showCollabArtists
                      ? entry.artists.map((artist) => artist.name).join(" · ")
                      : null,
                    entry.subtitle,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : [
                    detail?.artists.find((artist) => artist.id === primaryArtist.id)?.country ??
                      primaryArtist.country,
                    entry.subtitle ?? dict.drawer.artistCardFallback,
                  ]
                    .filter(Boolean)
                    .join(" · ");

              if (!subtitleText && !isAdmin) {
                return null;
              }

              return (
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                  {subtitleText ? (
                    <span className="font-mono text-[0.75rem] uppercase text-ink-muted">
                      {subtitleText}
                    </span>
                  ) : null}
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() =>
                        editingArtists ? setEditingArtists(false) : openArtistEditor()
                      }
                      className="cursor-pointer font-mono text-[0.72rem] text-ink-muted underline underline-offset-4 transition-colors hover:text-acid"
                    >
                      {dict.drawer.editArtists}
                    </button>
                  ) : null}
                </div>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-col gap-5 p-4 sm:gap-6 sm:p-6">
          {isAdmin && editingArtists ? (
            <div className="flex flex-col gap-3 border border-line-strong bg-surface p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                    {dict.manage.entryBillingName}
                  </span>
                  <input
                    type="text"
                    value={billingNameDraft}
                    onChange={(event) => setBillingNameDraft(event.target.value)}
                    className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                    {dict.manage.entrySubtitle}
                  </span>
                  <input
                    type="text"
                    value={subtitleDraft}
                    onChange={(event) => setSubtitleDraft(event.target.value)}
                    className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
                  {dict.manage.linkedArtists}
                </span>
                <input
                  type="text"
                  value={artistsCsvDraft}
                  onChange={(event) => setArtistsCsvDraft(event.target.value)}
                  placeholder={dict.manage.linkedArtistsPlaceholder}
                  className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                />
              </label>
              {artistsError ? (
                <p className="font-mono text-[0.68rem] text-ink-muted">{artistsError}</p>
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <HairlineButton type="button" size="sm" onClick={handleReparseArtists}>
                  {dict.manage.reparseArtists}
                </HairlineButton>
                <HairlineButton type="button" size="sm" onClick={() => setEditingArtists(false)}>
                  {dict.admin.cancelEdit}
                </HairlineButton>
                <HairlineButton
                  type="button"
                  variant="acid"
                  size="sm"
                  disabled={savingArtists}
                  onClick={() => void handleSaveArtists()}
                >
                  {savingArtists ? dict.common.saving : dict.manage.saveEntryArtists}
                </HairlineButton>
              </div>
            </div>
          ) : null}

          {/* Entry pre-festival rating (requires following the festival edition) */}
          {!canRatePerformance ? (
            <div className="border border-line">
              <div className="border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink">
                {dict.drawer.addFestivalToRateTitle}
              </div>
              <div className="flex flex-col gap-3 p-4">
                <p className="font-serif text-[1.02rem] text-ink-muted">
                  {dict.drawer.addFestivalToRateHint}
                </p>
                {onAddFestival ? (
                  <div>
                    <HairlineButton
                      variant="acid"
                      size="sm"
                      disabled={addingFestival}
                      onClick={() => void onAddFestival()}
                    >
                      {dict.catalog.addEditionAction}
                    </HairlineButton>
                  </div>
                ) : null}
              </div>
            </div>
          ) : isPast ? (
            <>
              {/* Post-festival rating takes priority at the top once festival has ended */}
              <div className="border border-line-strong">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink">
                  <span className="font-semibold">{dict.drawer.postFestivalTitle}</span>
                  <div className="flex items-center gap-1.5">
                    {entry.preRating !== null && liveRatingDraft !== null ? (
                      <span className="border border-line px-1.5 py-0.5 text-[0.64rem] text-ink-muted">
                        {entry.preRating}/5 → {liveRatingDraft}/5
                      </span>
                    ) : null}
                    {liveRatingDraft !== null ? (
                      <span
                        className={`border px-1.5 py-0.5 text-[0.64rem] ${
                          liveRatingDraft >= 4
                            ? "border-acid bg-acid font-semibold text-acid-ink"
                            : "border-line text-ink"
                        }`}
                      >
                        {dict.drawer.liveBadge(liveRatingDraft)}
                      </span>
                    ) : null}
                  </div>
                </div>
                {postFestivalBody}
              </div>

              {/* Pre-festival expectation shown as compact read-only reference below */}
              <div className="border border-line">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2 font-mono text-[0.68rem] uppercase tracking-[0.1em] text-ink-muted">
                  <span>{dict.drawer.entrySectionTitle}</span>
                  {entry.preRating !== null ? (
                    <ScoreBadge rating={entry.preRating} size="xs" />
                  ) : null}
                </div>
                <div className="flex flex-col gap-2 px-4 py-3">
                  {hasPreContent ? (
                    entry.preNotes.trim().length > 0 ? (
                      <p className="whitespace-pre-wrap font-serif text-[1.02rem] text-ink">
                        {entry.preNotes}
                      </p>
                    ) : entry.preRating !== null ? (
                      <p className="font-mono text-[0.72rem] uppercase tracking-[0.06em] text-ink-muted">
                        {dict.drawer.preBadge(entry.preRating)}
                      </p>
                    ) : null
                  ) : (
                    <p className="font-serif text-[0.98rem] italic text-ink-muted">
                      {dict.drawer.noPreRatingBeforeFestival}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="border border-line">
              <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink">
                <span>{dict.drawer.entrySectionTitle}</span>
              </div>
              <div className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap gap-1.5">
                  {statusLabels.map((item) => {
                    const isActive = entry.status === item.value;
                    return (
                      <HairlineButton
                        key={item.value}
                        variant={isActive ? "inverted" : "default"}
                        onClick={() => onStatusEntry(entry.id, item.value)}
                      >
                        {item.label}
                      </HairlineButton>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <RatingControl
                    value={entry.preRating}
                    onRate={(value) => onRateEntry(entry.id, value)}
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                    <span>{dict.drawer.entryPreNotesLabel}</span>
                    <span>
                      {preNotesState === "saving"
                        ? dict.common.saving
                        : preNotesState === "saved"
                          ? dict.common.saved
                          : preNotesState === "queued"
                            ? dict.pwa.changeQueued
                            : preNotesState === "error"
                              ? dict.common.saveError
                              : ""}
                    </span>
                  </div>
                  <TextArea
                    aria-label={dict.drawer.entryPreNotesLabel}
                    value={preNotesDraft}
                    onChange={(event) => handlePreNotesChange(event.target.value)}
                    onBlur={() => void flushPreNotes(preNotesDraft)}
                    placeholder={dict.drawer.entryPreNotesPlaceholder}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Joint act quick links (collaborations) */}
          {isCollaboration ? <ExternalMusicLinks query={entry.billingName} size="md" /> : null}

          {/* Global artist ratings */}
          <div>
            <div className="mb-1 font-mono text-[0.72rem] uppercase tracking-[0.1em] text-ink-muted">
              {isCollaboration ? dict.drawer.entryArtistsTitle : dict.drawer.artistRatingGlobal}
            </div>
            <p className="mb-2.5 font-serif text-[0.94rem] italic text-ink-muted">
              {dict.drawer.artistRatingGlobalHint}
            </p>
            <div
              className={`grid gap-px border border-line bg-line ${
                entry.artists.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
              }`}
            >
              {entry.artists.map((artist) => {
                const artistDetail = detail?.artists.find((item) => item.id === artist.id);
                const rating = artist.rating;
                const notes = artistNotesDraft[artist.id] ?? artistDetail?.notes ?? artist.notes;
                const state = artistNotesState[artist.id] ?? "idle";
                return (
                  <div key={artist.id} className="flex flex-col gap-3 bg-bg p-4">
                    <div className="flex flex-col gap-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-display text-[1.3rem] font-extrabold leading-tight tracking-[-0.02em]">
                          {artist.name}
                        </div>
                        {isCollaboration ? (
                          <div className="font-mono text-[0.66rem] uppercase text-ink-muted">
                            {dict.drawer.artistRatingGlobal}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex justify-end">
                        <RatingControl
                          value={rating}
                          onRate={(value) => onRateArtist(artist.id, value)}
                        />
                      </div>
                    </div>

                    <ExternalMusicLinks query={artist.name} mbid={artistDetail?.mbid} size="sm" />

                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => setDisambigArtist({ id: artist.id, name: artist.name })}
                        className="self-start cursor-pointer font-mono text-[0.66rem] text-ink-muted underline underline-offset-4 transition-colors hover:text-acid"
                      >
                        {dict.drawer.notThisArtist}
                      </button>
                    ) : null}

                    {isAdmin ? (
                      <ArtistPhotoAdminControls
                        artistId={artist.id}
                        hasPhoto={Boolean(artistDetail?.imagePath ?? artist.imagePath)}
                        onChanged={() => {
                          if (entryId) {
                            void loadDetail(entryId, true);
                          }
                          onEntryArtistsSaved?.();
                        }}
                      />
                    ) : null}

                    <details open={!isCollaboration} className="border border-line">
                      <summary className="cursor-pointer px-3 py-2 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted">
                        {dict.drawer.personalNotes} · {dict.drawer.biography}
                      </summary>
                      <div className="flex flex-col gap-3 border-t border-line p-3">
                        <div className="flex items-center justify-between font-mono text-[0.66rem] uppercase text-ink-muted">
                          <span>{dict.drawer.personalNotes}</span>
                          <span>
                            {state === "saving"
                              ? dict.common.saving
                              : state === "saved"
                                ? dict.common.saved
                                : state === "error"
                                  ? dict.common.saveError
                                  : ""}
                          </span>
                        </div>
                        <textarea
                          aria-label={`${dict.drawer.personalNotes} · ${artist.name}`}
                          value={notes}
                          onChange={(event) =>
                            handleArtistNotesChange(artist.id, event.target.value)
                          }
                          onBlur={() => {
                            const timeout = artistDebounceRef.current.get(artist.id);
                            if (timeout) {
                              clearTimeout(timeout);
                              artistDebounceRef.current.delete(artist.id);
                            }
                            void flushArtistNotes(artist.id, notes);
                          }}
                          placeholder={dict.drawer.notesPlaceholder}
                          className="min-h-[72px] w-full resize-y border border-line bg-surface p-3 font-serif text-[1.05rem] text-ink placeholder:text-ink-muted focus:border-acid focus:outline-none"
                        />
                        <p className="font-serif text-[1.05rem] leading-[1.4] text-ink">
                          {artistDetail?.bio
                            ? artistDetail.bio
                            : loadingDetail
                              ? dict.drawer.loadingInfo
                              : dict.drawer.noBioYet}
                        </p>
                        {artistDetail && artistDetail.appearances.length > 0 ? (
                          <div>
                            <div className="mb-1.5 font-mono text-[0.64rem] uppercase tracking-[0.08em] text-ink-muted">
                              {dict.drawer.festivalHistoryTitle}
                            </div>
                            <ul className="border-t border-line">
                              {artistDetail.appearances.map((appearance) => (
                                <li
                                  key={appearance.entryId}
                                  className="flex flex-wrap items-center justify-between gap-1 border-b border-line py-1.5 font-mono text-[0.66rem]"
                                >
                                  <span>
                                    {appearance.festivalName} {appearance.festivalYear}
                                    {appearance.day ? ` · ${appearance.day}` : ""}
                                    {appearance.stage ? ` · ${appearance.stage}` : ""}
                                  </span>
                                  <span className="text-ink-muted">
                                    {appearance.isCollaboration
                                      ? ` · ${appearance.billingName}`
                                      : ""}
                                    {appearance.preRating !== null
                                      ? ` · ${dict.drawer.preBadge(appearance.preRating)}`
                                      : ""}
                                    {appearance.liveRating !== null
                                      ? ` · ${dict.drawer.liveBadge(appearance.liveRating)}`
                                      : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Discography: joint shelf first, then each artist */}
          {detail ? (
            <div className="flex flex-col gap-5">
              {detail.jointAlbums.length > 0
                ? renderShelf(
                    dict.drawer.jointAlbumsTitle,
                    detail.jointAlbums,
                    entry.billingName,
                    entry.artists.length > 2,
                  )
                : null}
              {detail.individualShelves.map((shelf) => {
                const shelfArtist = entry.artists.find((artist) => artist.id === shelf.artistId);
                const name = shelfArtist?.name ?? shelf.artistName;
                return (
                  <div key={shelf.artistId}>
                    {renderShelf(dict.drawer.discographyFor(name), shelf.albums, name)}
                  </div>
                );
              })}
              {detail.jointAlbums.length === 0 &&
              detail.individualShelves.every((shelf) => shelf.albums.length === 0) ? (
                <p className="font-mono text-xs uppercase text-ink-muted">
                  {loadingDetail ? dict.drawer.loadingDiscography : dict.drawer.noAlbumsYet}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="font-mono text-xs uppercase text-ink-muted">
              {loadingDetail ? dict.drawer.loadingDiscography : dict.drawer.noAlbumsYet}
            </p>
          )}

          {/* Friends' ratings for this entry */}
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
                        {review.preRating !== null ? (
                          <ScoreBadge
                            rating={review.preRating}
                            label={dict.drawer.preBadge(review.preRating)}
                            size="sm"
                          />
                        ) : null}
                        {review.liveRating !== null ? (
                          <ScoreBadge
                            rating={review.liveRating}
                            label={dict.drawer.liveBadge(review.liveRating)}
                            size="sm"
                          />
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Post-festival: collapsed and secondary while festival is upcoming */}
          {canRatePerformance && !isPast ? (
            <details open={entry.liveRating !== null} className="border border-line">
              <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-2.5 font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <span>{dict.drawer.postFestivalTitle}</span>
                {entry.liveRating !== null ? (
                  <span className="border border-acid bg-acid px-1.5 py-0.5 text-[0.64rem] font-semibold text-acid-ink">
                    {dict.drawer.liveBadge(entry.liveRating)}
                  </span>
                ) : null}
              </summary>
              {postFestivalBody}
            </details>
          ) : null}
        </div>
      </div>
    ) : null;

  const stepperControls =
    onPrevEntry || onNextEntry ? (
      <div className="flex shrink-0 items-stretch border-l border-line">
        {entryPositionLabel ? (
          <span className="hidden items-center px-2.5 font-mono text-[0.68rem] uppercase text-ink-muted sm:inline-flex">
            {entryPositionLabel}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => {
            flushLiveOnBlur();
            onPrevEntry?.();
          }}
          disabled={!hasPrevEntry}
          aria-label={dict.drawer.prevEntryAria}
          className="cursor-pointer border-l border-line px-3 font-mono text-xs text-ink transition-colors hover:bg-surface-elevated disabled:cursor-not-allowed disabled:opacity-35"
        >
          ←
        </button>
        <button
          type="button"
          onClick={() => {
            flushLiveOnBlur();
            onNextEntry?.();
          }}
          disabled={!hasNextEntry}
          aria-label={dict.drawer.nextEntryAria}
          className="cursor-pointer border-l border-line px-3 font-mono text-xs text-ink transition-colors hover:bg-surface-elevated disabled:cursor-not-allowed disabled:opacity-35"
        >
          →
        </button>
      </div>
    ) : null;

  return (
    <>
      {mode === "inline" ? (
        entry ? (
          <aside
            aria-label={entry ? dict.drawer.artistAria(entry.billingName) : dict.drawer.defaultAria}
            className="sticky top-[calc(var(--kue-sticky-top)+50px)] flex h-[calc(100dvh-var(--kue-sticky-top)-50px)] flex-col border-l border-line bg-bg"
          >
            <div className="flex h-[50px] shrink-0 items-stretch justify-between border-b border-line">
              <div className="flex min-w-0 flex-1 items-center px-4">
                <span className="truncate font-mono text-[0.72rem] uppercase tracking-[0.08em] text-ink-muted">
                  {headerLabel}
                </span>
              </div>
              {stepperControls}
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 cursor-pointer border-l border-line px-3.5 font-mono text-[0.7rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:bg-acid hover:text-acid-ink"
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
          headerActions={stepperControls}
          ariaLabel={entry ? dict.drawer.artistAria(entry.billingName) : dict.drawer.defaultAria}
        >
          {content}
        </Drawer>
      )}

      {isAdmin && disambigArtist ? (
        <DisambiguateModal
          open={disambigArtist !== null}
          onClose={() => setDisambigArtist(null)}
          artistId={disambigArtist.id}
          artistName={disambigArtist.name}
          onDisambiguated={() => {
            if (entryId) {
              void loadDetail(entryId, true);
            }
            onEntryArtistsSaved?.();
          }}
        />
      ) : null}
    </>
  );
}
