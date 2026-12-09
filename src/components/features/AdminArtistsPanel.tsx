"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  adminAddArtistAliasAction,
  adminCreateArtistAction,
  adminDeleteArtistAction,
  adminGetArtistRowAction,
  adminListArtistsAction,
  adminMergeArtistsAction,
  adminRemoveArtistAliasAction,
  adminResyncArtistAction,
  adminUpdateArtistAction,
} from "@/actions/admin-actions";
import { ArtistPhotoAdminControls } from "@/components/features/ArtistPhotoAdminControls";
import type { AdminArtistListDTO, AdminArtistRowDTO } from "@/components/features/types";
import { Artwork } from "@/components/ui/Artwork";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { toMediaApiUrl } from "@/domain/media-url";
import type { AdminArtistFilter } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

const DisambiguateModal = dynamic(() =>
  import("@/components/features/DisambiguateModal").then((mod) => mod.DisambiguateModal),
);

interface AdminArtistsPanelProps {
  initialData: AdminArtistListDTO;
  onTotalArtistsChange: (delta: number) => void;
}

export function AdminArtistsPanel({ initialData, onTotalArtistsChange }: AdminArtistsPanelProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const formId = useId();
  const t = dict.admin.artists;

  const [data, setData] = useState<AdminArtistListDTO>(initialData);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AdminArtistFilter>("ALL");
  const [page, setPage] = useState(initialData.page);
  const [loadingList, setLoadingList] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create artist inline form
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAliasesRaw, setNewAliasesRaw] = useState("");
  const [newCountry, setNewCountry] = useState("");

  // Expanded artist editor
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCountry, setEditCountry] = useState("");
  const [keepOldAsAlias, setKeepOldAsAlias] = useState(true);
  const [newAliasDraft, setNewAliasDraft] = useState("");

  // Merge target search
  const [mergeQuery, setMergeQuery] = useState("");
  const [mergeCandidates, setMergeCandidates] = useState<AdminArtistRowDTO[]>([]);
  const [searchingMerge, setSearchingMerge] = useState(false);

  // Disambiguate modal
  const [disambigArtist, setDisambigArtist] = useState<{ id: string; name: string } | null>(null);

  const isFirstRenderRef = useRef(true);
  const fetchSeqRef = useRef(0);

  const loadList = useCallback(
    async (nextQuery: string, nextFilter: AdminArtistFilter, nextPage: number) => {
      const seq = ++fetchSeqRef.current;
      setLoadingList(true);
      try {
        const res = await adminListArtistsAction({
          query: nextQuery,
          filter: nextFilter,
          page: nextPage,
          pageSize: initialData.pageSize,
        });
        if (seq !== fetchSeqRef.current) return;
        if (res.ok) {
          setData(res.data);
        } else {
          setError(res.error);
        }
      } catch {
        if (seq === fetchSeqRef.current) {
          setError(dict.common.unexpectedError);
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoadingList(false);
        }
      }
    },
    [initialData.pageSize, dict.common.unexpectedError],
  );

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void loadList(query, filter, page);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, filter, page, loadList]);

  useEffect(() => {
    const trimmed = mergeQuery.trim();
    if (!expandedId || trimmed.length < 2) {
      setMergeCandidates([]);
      setSearchingMerge(false);
      return;
    }
    let cancelled = false;
    setSearchingMerge(true);
    const timer = setTimeout(() => {
      void adminListArtistsAction({ query: trimmed, filter: "ALL", page: 1, pageSize: 8 })
        .then((res) => {
          if (cancelled) return;
          if (res.ok) {
            setMergeCandidates(res.data.items.filter((item) => item.id !== expandedId));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingMerge(false);
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mergeQuery, expandedId]);

  const replaceArtistInList = useCallback((updated: AdminArtistRowDTO) => {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
    }));
  }, []);

  const refreshSingleArtist = useCallback(
    async (artistId: string, options: { syncEditDraft?: boolean } = {}) => {
      const res = await adminGetArtistRowAction(artistId);
      if (res.ok && res.data) {
        replaceArtistInList(res.data);
        if (options.syncEditDraft && expandedId === artistId) {
          setEditName(res.data.name);
          setEditCountry(res.data.country ?? "");
        }
      }
    },
    [expandedId, replaceArtistInList],
  );

  // Poll visible artists that are currently PENDING or SYNCING so background syncs reflect live.
  const activeSyncIdsKey = data.items
    .filter((item) => item.syncStatus === "PENDING" || item.syncStatus === "SYNCING")
    .slice(0, 5)
    .map((item) => item.id)
    .join(",");

  useEffect(() => {
    if (!activeSyncIdsKey) return;
    const ids = activeSyncIdsKey.split(",").filter(Boolean);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) {
        return;
      }
      for (const id of ids) {
        void refreshSingleArtist(id);
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [activeSyncIdsKey, refreshSingleArtist]);

  const openManage = (artist: AdminArtistRowDTO) => {
    setError(null);
    setNotice(null);
    if (expandedId === artist.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(artist.id);
    setEditName(artist.name);
    setEditCountry(artist.country ?? "");
    setKeepOldAsAlias(true);
    setNewAliasDraft("");
    setMergeQuery("");
    setMergeCandidates([]);
  };

  const handleCreateArtist = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyKey("create-artist");

    const aliases = newAliasesRaw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    try {
      const res = await adminCreateArtistAction({
        name: newName,
        aliases: aliases.length > 0 ? aliases : undefined,
        country: newCountry.trim() ? newCountry.trim() : null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNewName("");
      setNewAliasesRaw("");
      setNewCountry("");
      setShowCreate(false);
      setNotice(t.createdNotice(res.data.name));
      onTotalArtistsChange(1);
      await loadList(query, filter, 1);
      setPage(1);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateDetails = async (
    event: React.FormEvent<HTMLFormElement>,
    artist: AdminArtistRowDTO,
  ) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyKey(`update-${artist.id}`);
    try {
      const res = await adminUpdateArtistAction({
        artistId: artist.id,
        name: editName,
        country: editCountry.trim() ? editCountry.trim() : null,
        keepOldNameAsAlias: keepOldAsAlias,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      replaceArtistInList(res.data);
      setEditName(res.data.name);
      setEditCountry(res.data.country ?? "");
      setNotice(t.updatedNotice);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddAlias = async (
    event: React.FormEvent<HTMLFormElement>,
    artist: AdminArtistRowDTO,
  ) => {
    event.preventDefault();
    const trimmed = newAliasDraft.trim();
    if (!trimmed) return;
    setError(null);
    setNotice(null);
    setBusyKey(`add-alias-${artist.id}`);
    try {
      const res = await adminAddArtistAliasAction({
        artistId: artist.id,
        name: trimmed,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      replaceArtistInList(res.data);
      setNewAliasDraft("");
      setNotice(t.aliasAddedNotice);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveAlias = async (artistId: string, aliasId: string) => {
    setError(null);
    setNotice(null);
    setBusyKey(`rm-alias-${aliasId}`);
    try {
      const res = await adminRemoveArtistAliasAction({ artistId, aliasId });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      replaceArtistInList(res.data);
      setNotice(t.aliasRemovedNotice);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const executeResync = async (artist: AdminArtistRowDTO, clearIdentity: boolean) => {
    setError(null);
    setNotice(null);
    setBusyKey(`resync-${artist.id}-${clearIdentity ? "clear" : "keep"}`);
    try {
      const res = await adminResyncArtistAction({
        artistId: artist.id,
        clearIdentity,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      replaceArtistInList(res.data);
      setNotice(clearIdentity ? t.identityClearedNotice : t.resyncQueuedNotice);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleResync = (artist: AdminArtistRowDTO, clearIdentity: boolean) => {
    if (clearIdentity) {
      setPendingConfirm({
        title: t.clearIdentityButton,
        message: t.clearIdentityConfirm(artist.name),
        confirmLabel: t.clearIdentityButton,
        onConfirm: () => executeResync(artist, true),
      });
      return;
    }
    void executeResync(artist, false);
  };

  const executeMerge = async (source: AdminArtistRowDTO, target: AdminArtistRowDTO) => {
    setError(null);
    setNotice(null);
    setBusyKey(`merge-${source.id}-${target.id}`);
    try {
      const res = await adminMergeArtistsAction({
        sourceArtistId: source.id,
        targetArtistId: target.id,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setExpandedId(null);
      setMergeQuery("");
      setMergeCandidates([]);
      setNotice(t.mergedNotice(source.name, target.name));
      onTotalArtistsChange(-1);
      await loadList(query, filter, page);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleMerge = (source: AdminArtistRowDTO, target: AdminArtistRowDTO) => {
    setPendingConfirm({
      title: t.mergeButton,
      message: t.mergeConfirm(source.name, target.name),
      confirmLabel: t.mergeButton,
      onConfirm: () => executeMerge(source, target),
    });
  };

  const executeDelete = async (artist: AdminArtistRowDTO) => {
    setError(null);
    setNotice(null);
    setBusyKey(`del-artist-${artist.id}`);
    try {
      const res = await adminDeleteArtistAction({ artistId: artist.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setExpandedId((prev) => (prev === artist.id ? null : prev));
      setNotice(t.deletedNotice(artist.name));
      onTotalArtistsChange(-1);
      await loadList(query, filter, page);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = (artist: AdminArtistRowDTO) => {
    setPendingConfirm({
      title: t.deleteButton,
      message: t.deleteConfirm(artist.name),
      confirmLabel: t.deleteButton,
      onConfirm: () => executeDelete(artist),
    });
  };

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const rangeFrom = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const rangeTo = Math.min(data.total, data.page * data.pageSize);

  const filterOptions: Array<{ key: AdminArtistFilter; label: string }> = [
    { key: "ALL", label: t.filterAll },
    { key: "UNASSIGNED", label: t.filterUnassigned },
    { key: "NO_PHOTO", label: t.filterNoPhoto },
    { key: "UNIDENTIFIED", label: t.filterUnidentified },
    { key: "WITH_ALIASES", label: t.filterWithAliases },
  ];

  return (
    <section>
      {/* Toolbar: Search + New Artist */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 sm:px-6">
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder={t.searchPlaceholder}
          className="min-w-[220px] flex-1 bg-transparent font-mono text-xs text-ink placeholder:text-ink-muted focus:outline-none"
        />

        <HairlineButton
          variant={showCreate ? "inverted" : "acid"}
          size="sm"
          onClick={() => {
            setError(null);
            setNotice(null);
            setShowCreate((prev) => !prev);
          }}
        >
          {showCreate ? dict.common.close : t.newArtistButton}
        </HairlineButton>
      </div>

      {/* Filter pills */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-5 py-2.5 sm:px-6">
        {filterOptions.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => {
              setFilter(opt.key);
              setPage(1);
            }}
            className={`cursor-pointer border px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] transition-colors ${
              filter === opt.key
                ? "border-acid bg-acid font-semibold text-acid-ink"
                : "border-line text-ink-muted hover:border-line-strong hover:text-ink"
            }`}
          >
            {opt.label}
          </button>
        ))}
        {loadingList ? (
          <span className="ml-auto font-mono text-[0.66rem] uppercase text-ink-muted">
            {dict.common.searching}
          </span>
        ) : null}
      </div>

      {/* Inline Create Artist form */}
      {showCreate ? (
        <form
          onSubmit={(event) => void handleCreateArtist(event)}
          className="border-b border-line-strong bg-surface px-5 py-5 sm:px-6"
        >
          <h2 className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink">
            {t.createArtistTitle}
          </h2>
          <p className="mt-1 font-serif text-sm italic text-ink-muted">
            {t.createArtistDescription}
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-artist-name`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {t.nameLabel}
              </label>
              <input
                id={`${formId}-artist-name`}
                type="text"
                required
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder={t.namePlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-artist-aliases`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {t.aliasesLabel}
              </label>
              <input
                id={`${formId}-artist-aliases`}
                type="text"
                value={newAliasesRaw}
                onChange={(event) => setNewAliasesRaw(event.target.value)}
                placeholder={t.aliasesPlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-artist-country`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {t.countryLabel}
              </label>
              <input
                id={`${formId}-artist-country`}
                type="text"
                maxLength={10}
                value={newCountry}
                onChange={(event) => setNewCountry(event.target.value)}
                placeholder={t.countryPlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <HairlineButton type="button" size="sm" onClick={() => setShowCreate(false)}>
              {dict.admin.cancelEdit}
            </HairlineButton>
            <HairlineButton
              type="submit"
              variant="acid"
              size="sm"
              disabled={busyKey === "create-artist"}
            >
              {busyKey === "create-artist" ? t.creating : t.createSubmit}
            </HairlineButton>
          </div>
        </form>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="border-b border-line-strong bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="border-b border-acid bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {notice}
        </p>
      ) : null}

      {/* Artist Rows */}
      {data.items.length === 0 ? (
        <p className="px-5 py-10 text-center font-mono text-xs uppercase text-ink-muted sm:px-6">
          {t.empty}
        </p>
      ) : (
        <ul>
          {data.items.map((artist) => {
            const isExpanded = expandedId === artist.id;
            const photoSrc = toMediaApiUrl(artist.imagePath);

            return (
              <li key={artist.id} className="border-b border-line">
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <Artwork
                      src={photoSrc}
                      alt={artist.name}
                      seedText={artist.name}
                      variant="artist"
                      className="h-12 w-12 shrink-0"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold text-ink">
                          {artist.name}
                        </span>
                        {artist.country ? (
                          <span className="border border-line px-1.5 py-0.5 font-mono text-[0.62rem] uppercase text-ink-muted">
                            {artist.country}
                          </span>
                        ) : null}
                        <span
                          className={`px-1.5 py-0.5 font-mono text-[0.62rem] uppercase ${
                            artist.syncStatus === "FAILED"
                              ? "border border-red-500/60 text-red-500"
                              : artist.syncStatus === "SYNCED"
                                ? "border border-line text-ink-muted"
                                : "bg-acid/20 text-ink"
                          }`}
                        >
                          {artist.syncStatus}
                        </span>
                        {artist.imageLocked ? (
                          <span className="border border-acid/60 px-1.5 py-0.5 font-mono text-[0.62rem] uppercase text-ink">
                            {t.photoLockedBadge}
                          </span>
                        ) : !artist.imagePath ? (
                          <span className="border border-line px-1.5 py-0.5 font-mono text-[0.62rem] uppercase text-ink-muted">
                            {t.noPhotoBadge}
                          </span>
                        ) : null}
                        {!artist.mbid ? (
                          <span className="border border-line px-1.5 py-0.5 font-mono text-[0.62rem] uppercase text-ink-muted">
                            {t.mbidMissing}
                          </span>
                        ) : null}
                      </div>

                      {artist.aliases.length > 0 ? (
                        <div className="mt-1 font-mono text-[0.68rem] text-ink-muted">
                          <span className="uppercase">{t.alsoKnownAs}</span>{" "}
                          {artist.aliases.map((a) => a.name).join(" · ")}
                        </div>
                      ) : null}

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.66rem] uppercase text-ink-muted">
                        {artist.festivals.length === 0 ? (
                          <span className="border border-line px-1.5 py-0.5">
                            {t.noFestivalBadge}
                          </span>
                        ) : (
                          artist.festivals.slice(0, 4).map((fest) => (
                            <span
                              key={fest.editionId}
                              className="border border-line px-1.5 py-0.5 text-ink"
                            >
                              {fest.festivalName} {fest.year}
                            </span>
                          ))
                        )}
                        {artist.festivals.length > 4 ? (
                          <span>+{artist.festivals.length - 4}</span>
                        ) : null}
                        <span>{t.albumsCount(artist.albumsCount)}</span>
                        <span>{t.ratingsCount(artist.ratingsCount)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <HairlineButton
                      size="sm"
                      onClick={() => setDisambigArtist({ id: artist.id, name: artist.name })}
                    >
                      {t.reidentifyButton}
                    </HairlineButton>
                    <HairlineButton
                      variant={isExpanded ? "inverted" : "default"}
                      size="sm"
                      onClick={() => openManage(artist)}
                    >
                      {isExpanded ? dict.common.close : t.manageButton}
                    </HairlineButton>
                  </div>
                </div>

                {/* Expanded Artist Management Panel */}
                {isExpanded ? (
                  <div className="border-t border-line bg-surface px-5 py-5 sm:px-6">
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                      {/* 1. Primary name & country */}
                      <form
                        onSubmit={(event) => void handleUpdateDetails(event, artist)}
                        className="flex flex-col gap-3 border border-line bg-bg p-4"
                      >
                        <h3 className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink">
                          {t.editDetailsTitle}
                        </h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <label
                              htmlFor={`${formId}-edit-name-${artist.id}`}
                              className="font-mono text-[0.64rem] uppercase text-ink-muted"
                            >
                              {t.nameLabel}
                            </label>
                            <input
                              id={`${formId}-edit-name-${artist.id}`}
                              type="text"
                              required
                              value={editName}
                              onChange={(event) => setEditName(event.target.value)}
                              className="border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-edit-country-${artist.id}`}
                              className="font-mono text-[0.64rem] uppercase text-ink-muted"
                            >
                              {t.countryLabel}
                            </label>
                            <input
                              id={`${formId}-edit-country-${artist.id}`}
                              type="text"
                              maxLength={10}
                              value={editCountry}
                              onChange={(event) => setEditCountry(event.target.value)}
                              className="border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2 font-mono text-[0.68rem] text-ink-muted">
                          <input
                            type="checkbox"
                            checked={keepOldAsAlias}
                            onChange={(event) => setKeepOldAsAlias(event.target.checked)}
                          />
                          {t.keepOldNameAsAlias}
                        </label>

                        <div className="flex justify-end">
                          <HairlineButton
                            type="submit"
                            variant="acid"
                            size="sm"
                            disabled={busyKey === `update-${artist.id}`}
                          >
                            {t.saveDetails}
                          </HairlineButton>
                        </div>
                      </form>

                      {/* 2. Aliases (multiple names) */}
                      <div className="flex flex-col gap-3 border border-line bg-bg p-4">
                        <h3 className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink">
                          {t.aliasesTitle}
                        </h3>
                        <p className="font-serif text-sm italic text-ink-muted">{t.aliasesHint}</p>

                        {artist.aliases.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {artist.aliases.map((alias) => (
                              <span
                                key={alias.id}
                                className="inline-flex items-center gap-1.5 border border-line bg-surface px-2 py-1 font-mono text-[0.7rem] text-ink"
                              >
                                {alias.name}
                                <button
                                  type="button"
                                  aria-label={t.removeAliasAria(alias.name)}
                                  disabled={busyKey === `rm-alias-${alias.id}`}
                                  onClick={() => void handleRemoveAlias(artist.id, alias.id)}
                                  className="cursor-pointer text-ink-muted transition-colors hover:text-red-500 disabled:opacity-50"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null}

                        <form
                          onSubmit={(event) => void handleAddAlias(event, artist)}
                          className="flex gap-2"
                        >
                          <input
                            type="text"
                            value={newAliasDraft}
                            onChange={(event) => setNewAliasDraft(event.target.value)}
                            placeholder={t.addAliasPlaceholder}
                            className="flex-1 border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                          />
                          <HairlineButton
                            type="submit"
                            size="sm"
                            disabled={!newAliasDraft.trim() || busyKey === `add-alias-${artist.id}`}
                          >
                            {t.addAliasButton}
                          </HairlineButton>
                        </form>
                      </div>

                      {/* 3. Photo & Identity controls */}
                      <div className="flex flex-col gap-4 border border-line bg-bg p-4">
                        <div>
                          <h3 className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink">
                            {t.photoTitle}
                          </h3>
                          <div className="mt-2.5 flex items-center gap-3">
                            <Artwork
                              src={photoSrc}
                              alt={artist.name}
                              seedText={artist.name}
                              variant="artist"
                              className="h-16 w-16 shrink-0"
                            />
                            <ArtistPhotoAdminControls
                              artistId={artist.id}
                              hasPhoto={Boolean(artist.imagePath)}
                              onChanged={() => {
                                void refreshSingleArtist(artist.id);
                                router.refresh();
                              }}
                            />
                          </div>
                        </div>

                        <div className="border-t border-line pt-3">
                          <div className="font-mono text-[0.66rem] uppercase text-ink-muted">
                            MusicBrainz ID:{" "}
                            {artist.mbid ? (
                              <a
                                href={`https://musicbrainz.org/artist/${encodeURIComponent(artist.mbid)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-ink underline underline-offset-4 hover:text-acid"
                              >
                                {artist.mbid}
                              </a>
                            ) : (
                              <span>{t.mbidMissing}</span>
                            )}
                          </div>
                          {artist.syncError ? (
                            <p className="mt-1 font-mono text-[0.66rem] text-red-500">
                              {artist.syncError}
                            </p>
                          ) : null}
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <HairlineButton
                              size="sm"
                              onClick={() =>
                                setDisambigArtist({ id: artist.id, name: artist.name })
                              }
                            >
                              {t.reidentifyButton}
                            </HairlineButton>
                            <HairlineButton
                              size="sm"
                              disabled={busyKey === `resync-${artist.id}-keep`}
                              onClick={() => void handleResync(artist, false)}
                            >
                              {t.resyncButton}
                            </HairlineButton>
                            {artist.mbid ? (
                              <HairlineButton
                                size="sm"
                                disabled={busyKey === `resync-${artist.id}-clear`}
                                onClick={() => void handleResync(artist, true)}
                              >
                                {t.clearIdentityButton}
                              </HairlineButton>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* 4. Merge & Delete */}
                      <div className="flex flex-col justify-between gap-4 border border-line bg-bg p-4">
                        <div className="flex flex-col gap-2.5">
                          <h3 className="font-mono text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-ink">
                            {t.mergeTitle}
                          </h3>
                          <p className="font-serif text-sm italic text-ink-muted">{t.mergeHint}</p>
                          <input
                            type="search"
                            value={mergeQuery}
                            onChange={(event) => setMergeQuery(event.target.value)}
                            placeholder={t.mergeSearchPlaceholder}
                            className="border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                          />
                          {searchingMerge ? (
                            <span className="font-mono text-[0.66rem] uppercase text-ink-muted">
                              {dict.common.searching}
                            </span>
                          ) : null}
                          {mergeCandidates.length > 0 ? (
                            <ul className="border-t border-line">
                              {mergeCandidates.map((cand) => (
                                <li
                                  key={cand.id}
                                  className="flex items-center justify-between gap-2 border-b border-line py-2"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-semibold text-ink">
                                      {cand.name}
                                    </div>
                                    {cand.aliases.length > 0 ? (
                                      <div className="truncate font-mono text-[0.64rem] text-ink-muted">
                                        {cand.aliases.map((a) => a.name).join(" · ")}
                                      </div>
                                    ) : null}
                                  </div>
                                  <HairlineButton
                                    size="sm"
                                    disabled={busyKey === `merge-${artist.id}-${cand.id}`}
                                    onClick={() => void handleMerge(artist, cand)}
                                  >
                                    {t.mergeButton}
                                  </HairlineButton>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>

                        {artist.festivals.length === 0 ? (
                          <div className="flex justify-end border-t border-line pt-3">
                            <HairlineButton
                              size="sm"
                              disabled={busyKey === `del-artist-${artist.id}`}
                              onClick={() => void handleDelete(artist)}
                            >
                              {t.deleteButton}
                            </HairlineButton>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination */}
      {data.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 font-mono text-[0.7rem] uppercase text-ink-muted sm:px-6">
          <span>{t.showingRange(rangeFrom, rangeTo, data.total)}</span>
          {totalPages > 1 ? (
            <div className="flex items-center gap-2">
              <HairlineButton
                size="sm"
                disabled={page <= 1 || loadingList}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t.prevPage}
              </HairlineButton>
              <span>
                {page}/{totalPages}
              </span>
              <HairlineButton
                size="sm"
                disabled={page >= totalPages || loadingList}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                {t.nextPage}
              </HairlineButton>
            </div>
          ) : null}
        </div>
      ) : null}

      {disambigArtist ? (
        <DisambiguateModal
          open={Boolean(disambigArtist)}
          onClose={() => setDisambigArtist(null)}
          artistId={disambigArtist.id}
          artistName={disambigArtist.name}
          onDisambiguated={async () => {
            const id = disambigArtist.id;
            setNotice(t.reidentifiedNotice);
            await refreshSingleArtist(id);
            router.refresh();
          }}
        />
      ) : null}

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ""}
        message={pendingConfirm?.message ?? ""}
        confirmLabel={pendingConfirm?.confirmLabel ?? ""}
        busy={Boolean(busyKey)}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          const action = pendingConfirm?.onConfirm;
          setPendingConfirm(null);
          if (action) {
            void action();
          }
        }}
      />
    </section>
  );
}
