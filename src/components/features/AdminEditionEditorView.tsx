"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { adminUpdateEditionAction } from "@/actions/admin-actions";
import {
  adminUpdateEntryArtistsAction,
  deleteEntryAction,
  updateEntryScheduleAction,
} from "@/actions/entry-actions";
import { importLineupAction } from "@/actions/import-actions";
import { FestivalAutoSyncPanel } from "@/components/features/FestivalAutoSyncPanel";
import { PlaceAutocomplete } from "@/components/features/PlaceAutocomplete";
import type { FestivalEditDTO, LineupEntryDTO } from "@/components/features/types";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { PageHeading } from "@/components/ui/MobileScrollHeader";
import { formatSlotLabel, parseEntrySlots, serializeEntrySlots } from "@/domain/entry-slots";
import {
  adminCatalogPath,
  adminEditionEditPath,
  festivalCartelPath,
  festivalHomePath,
} from "@/domain/festival-routes";
import { parseRawLineup } from "@/domain/lineup-parser";
import type { PlaceCandidate } from "@/domain/schemas";
import type { SharedImportContent } from "@/domain/shared-import";
import { useI18n } from "@/i18n/context";

interface AdminEditionEditorViewProps {
  edition: FestivalEditDTO;
  initialEntries: LineupEntryDTO[];
  hasGeminiApiKey: boolean;
  sharedImport?: SharedImportContent | null;
}

type EditionTab = "details" | "artists" | "import" | "autosync";

interface EditableImportRow {
  key: string;
  included: boolean;
  billingName: string;
  artistsCsv: string;
  subtitle: string;
  day: string;
  stage: string;
  setTime: string;
}

function buildInitialPlace(edition: FestivalEditDTO): PlaceCandidate | null {
  if (!edition.location) {
    return null;
  }
  return {
    placeId: edition.locationPlaceId ?? `saved-ed-${edition.id}`,
    name: edition.location,
    province: edition.locationProvince,
    region: edition.locationRegion,
    country: edition.locationCountry,
    countryCode: edition.locationCountryCode,
    latitude: edition.locationLatitude ?? 0,
    longitude: edition.locationLongitude ?? 0,
  };
}

export function AdminEditionEditorView({
  edition,
  initialEntries,
  hasGeminiApiKey,
  sharedImport = null,
}: AdminEditionEditorViewProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const formId = useId();
  const savedNoticeKey = `kue:edition-saved:${edition.id}`;

  const [activeTab, setActiveTab] = useState<EditionTab>(() => {
    if (sharedImport?.text) {
      return "import";
    }
    if (sharedImport?.url) {
      return "autosync";
    }
    return "details";
  });

  // 1. Edition-specific metadata state (strictly separated from general festival brand data)
  const [year, setYear] = useState(String(edition.year));
  const [locationQuery, setLocationQuery] = useState(edition.location ?? "");
  const [selectedPlace, setSelectedPlace] = useState<PlaceCandidate | null>(() =>
    buildInitialPlace(edition),
  );
  const [locationInvalid, setLocationInvalid] = useState(false);
  const [startDate, setStartDate] = useState(edition.startDate ?? "");
  const [endDate, setEndDate] = useState(edition.endDate ?? "");
  const [lineupSourceUrl, setLineupSourceUrl] = useState(edition.lineupSourceUrl ?? "");
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsSaved, setDetailsSaved] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  // Keep the success notice visible after the year change remounts this view on a new URL.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (window.sessionStorage.getItem(savedNoticeKey) === "1") {
      window.sessionStorage.removeItem(savedNoticeKey);
      setDetailsSaved(true);
    }
  }, [savedNoticeKey]);

  // 2. Artists management state (inline schedule edit + removal)
  const [entries, setEntries] = useState<LineupEntryDTO[]>(initialEntries);
  const [artistQuery, setArtistQuery] = useState("");
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entrySlotsDraft, setEntrySlotsDraft] = useState<
    Array<{ id: string; day: string; stage: string; setTime: string }>
  >([{ id: "slot-0", day: "", stage: "", setTime: "" }]);
  const [entryBillingNameDraft, setEntryBillingNameDraft] = useState("");
  const [entrySubtitleDraft, setEntrySubtitleDraft] = useState("");
  const [entryArtistsCsvDraft, setEntryArtistsCsvDraft] = useState("");
  const [savingEntryId, setSavingEntryId] = useState<string | null>(null);
  const [scheduleSavedNotice, setScheduleSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setEntries(initialEntries);
  }, [initialEntries]);

  useEffect(() => {
    setLineupSourceUrl(edition.lineupSourceUrl ?? "");
  }, [edition.lineupSourceUrl]);

  // 3. Import new artists state
  const [rawText, setRawText] = useState(sharedImport?.text ?? "");
  const [rows, setRows] = useState<EditableImportRow[]>([]);
  const [showScheduleColumns, setShowScheduleColumns] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<{
    createdEntriesCount: number;
    newArtistsCount: number;
  } | null>(null);

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    setDetailsSaved(false);
    const yearMatch = nextStart.match(/^(\d{4})-/);
    if (yearMatch?.[1]) {
      setYear(yearMatch[1]);
    }
    if (endDate && nextStart && endDate < nextStart) {
      setEndDate("");
    }
  };

  const handleSaveDetails = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDetailsError(null);
    setDetailsSaved(false);

    if (locationQuery.trim().length > 0 && !selectedPlace) {
      setLocationInvalid(true);
      setDetailsError(dict.importer.locationInvalidError);
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      setDetailsError(dict.importer.dateOrderError);
      return;
    }

    setSavingDetails(true);
    try {
      const hasLocation = locationQuery.trim().length > 0 && selectedPlace !== null;
      const isSavedPlaceholderPlace = selectedPlace?.placeId === `saved-ed-${edition.id}`;

      const res = await adminUpdateEditionAction({
        editionId: edition.id,
        year: Number(year),
        location: hasLocation ? selectedPlace.name : null,
        locationProvince: hasLocation ? selectedPlace.province : null,
        locationRegion: hasLocation ? selectedPlace.region : null,
        locationCountry: hasLocation ? selectedPlace.country : null,
        locationCountryCode: hasLocation ? selectedPlace.countryCode : null,
        locationLatitude: hasLocation ? selectedPlace.latitude : null,
        locationLongitude: hasLocation ? selectedPlace.longitude : null,
        locationPlaceId:
          hasLocation && !isSavedPlaceholderPlace
            ? selectedPlace.placeId
            : hasLocation
              ? edition.locationPlaceId
              : null,
        startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`) : null,
        endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`) : null,
        lineupSourceUrl: lineupSourceUrl.trim() || null,
      });

      if (!res.ok) {
        setDetailsError(res.error);
        return;
      }

      setDetailsSaved(true);
      if (res.data.year !== edition.year || res.data.brandSlug !== edition.brandSlug) {
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(savedNoticeKey, "1");
        }
        router.replace(
          adminEditionEditPath({ brandSlug: res.data.brandSlug, year: res.data.year }),
        );
      } else {
        router.refresh();
      }
    } catch {
      setDetailsError(dict.errors.updateFestival);
    } finally {
      setSavingDetails(false);
    }
  };

  const handleRemoveEntry = async (entryId: string) => {
    setRemoveError(null);
    setScheduleSavedNotice(null);
    setRemovingId(entryId);
    try {
      const res = await deleteEntryAction({ entryId });
      if (!res.ok) {
        setRemoveError(res.error);
        return;
      }
      setEntries((prev) => prev.filter((item) => item.id !== entryId));
      setEditingEntryId((prev) => (prev === entryId ? null : prev));
      router.refresh();
    } catch {
      setRemoveError(dict.common.unexpectedError);
    } finally {
      setRemovingId(null);
    }
  };

  const openEditEntrySchedule = (entry: LineupEntryDTO) => {
    setRemoveError(null);
    setScheduleSavedNotice(null);
    if (editingEntryId === entry.id) {
      setEditingEntryId(null);
      return;
    }
    setEditingEntryId(entry.id);
    const existingSlots = parseEntrySlots(entry.slots, {
      day: entry.day,
      stage: entry.stage,
      setTime: entry.setTime,
    });
    setEntrySlotsDraft(
      existingSlots.length > 0
        ? existingSlots.map((slot, idx) => ({
            id: `slot-${idx}`,
            day: slot.day ?? "",
            stage: slot.stage ?? "",
            setTime: slot.setTime ?? "",
          }))
        : [{ id: "slot-0", day: "", stage: "", setTime: "" }],
    );
    setEntryBillingNameDraft(entry.billingName);
    setEntrySubtitleDraft(entry.subtitle ?? "");
    setEntryArtistsCsvDraft(entry.artists.map((artist) => artist.name).join(", "));
  };

  const handleReparseEntryArtists = () => {
    const parsed = parseRawLineup(entryBillingNameDraft.trim() || entrySubtitleDraft.trim());
    const first = parsed[0];
    if (first && first.artistNames.length > 0) {
      setEntryArtistsCsvDraft(first.artistNames.join(", "));
    }
  };

  const handleSaveEntrySchedule = async (
    event: React.FormEvent<HTMLFormElement>,
    entry: LineupEntryDTO,
  ) => {
    event.preventDefault();
    setRemoveError(null);
    setScheduleSavedNotice(null);
    const artistNames = entryArtistsCsvDraft
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    if (artistNames.length === 0) {
      setRemoveError(dict.manage.linkedArtists);
      return;
    }
    setSavingEntryId(entry.id);
    try {
      const serialized = serializeEntrySlots(entrySlotsDraft);
      const res = await updateEntryScheduleAction({
        entryId: entry.id,
        day: serialized.day,
        stage: serialized.stage,
        setTime: serialized.setTime,
        slots: serialized.slots,
      });
      if (!res.ok) {
        setRemoveError(res.error);
        return;
      }
      const artistsRes = await adminUpdateEntryArtistsAction({
        entryId: entry.id,
        billingName: entryBillingNameDraft.trim() || entry.billingName,
        subtitle: entrySubtitleDraft.trim() || null,
        artistNames,
      });
      if (!artistsRes.ok) {
        setRemoveError(artistsRes.error);
        return;
      }
      setEntries((prev) =>
        prev.map((item) => {
          if (item.id !== entry.id) {
            return item;
          }
          const existingByName = new Map(
            item.artists.map((artist) => [artist.name.trim().toLowerCase(), artist]),
          );
          const nextArtists = artistNames.map((name, index) => {
            const matched = existingByName.get(name.trim().toLowerCase());
            if (matched) {
              return { ...matched, name };
            }
            return {
              id: artistsRes.data.artistIds[index] ?? `${entry.id}-artist-${index}`,
              name,
              country: null,
              imagePath: null,
              rating: null,
              notes: "",
              syncStatus: "PENDING" as const,
            };
          });
          return {
            ...item,
            billingName: entryBillingNameDraft.trim() || entry.billingName,
            subtitle: entrySubtitleDraft.trim() || null,
            day: res.data.day,
            stage: res.data.stage,
            setTime: res.data.setTime,
            slots: res.data.slots,
            artists: nextArtists,
          };
        }),
      );
      setEditingEntryId(null);
      setScheduleSavedNotice(dict.drawer.setSaved);
      router.refresh();
    } catch {
      setRemoveError(dict.errors.saveSchedule);
    } finally {
      setSavingEntryId(null);
    }
  };

  const handleParse = () => {
    setImportError(null);
    setImportSummary(null);
    const parsed = parseRawLineup(rawText);
    setRows(
      parsed.map((item, idx) => ({
        key: `${idx}-${item.billingName}`,
        included: true,
        billingName: item.billingName,
        artistsCsv: item.artistNames.join(", "),
        subtitle: item.subtitle ?? "",
        day: item.day ?? "",
        stage: item.stage ?? "",
        setTime: item.setTime ?? "",
      })),
    );
  };

  const updateImportRow = (index: number, patch: Partial<EditableImportRow>) => {
    setRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const handleConfirmImport = async () => {
    const includedRows = rows
      .filter((row) => row.included && row.billingName.trim().length > 0)
      .map((row) => ({
        billingName: row.billingName.trim(),
        artistNames: row.artistsCsv
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        subtitle: row.subtitle.trim() || null,
        day: showScheduleColumns ? row.day.trim() || null : null,
        stage: showScheduleColumns ? row.stage.trim() || null : null,
        setTime: showScheduleColumns ? row.setTime.trim() || null : null,
        included: true,
      }))
      .filter((row) => row.artistNames.length > 0);

    if (includedRows.length === 0) {
      setImportError(dict.importer.noValidRowsError);
      return;
    }

    setImporting(true);
    setImportError(null);
    try {
      const res = await importLineupAction({
        festivalId: edition.id,
        rows: includedRows,
      });
      if (!res.ok) {
        setImportError(res.error);
        return;
      }
      setImportSummary({
        createdEntriesCount: res.data.createdEntriesCount,
        newArtistsCount: res.data.newArtistsCount,
      });
      setRawText("");
      setRows([]);
      router.refresh();
    } catch {
      setImportError(dict.common.unexpectedError);
    } finally {
      setImporting(false);
    }
  };

  const filteredEntries = artistQuery.trim()
    ? entries.filter((entry) => {
        const needle = artistQuery.trim().toLowerCase();
        return (
          entry.billingName.toLowerCase().includes(needle) ||
          (entry.subtitle?.toLowerCase().includes(needle) ?? false) ||
          entry.artists.some((artist) => artist.name.toLowerCase().includes(needle))
        );
      })
    : entries;

  const includedCount = rows.filter((row) => row.included).length;
  const pendingDiffCount =
    (edition.pendingLineupDiff?.added.length ?? 0) +
    (edition.pendingLineupDiff?.updated.length ?? 0);

  const tabs: Array<{ id: EditionTab; label: string }> = [
    { id: "details", label: dict.manage.tabDetails },
    { id: "artists", label: dict.manage.tabArtists(entries.length) },
    { id: "import", label: dict.manage.tabImport },
    { id: "autosync", label: dict.manage.tabAutoSync(pendingDiffCount) },
  ];

  const siblingYears = [...edition.existingYears].sort((a, b) => b - a);

  return (
    <main className="w-full">
      {/* Admin Edition Header */}
      <section className="border-b border-line px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={adminCatalogPath()}
            className="font-mono text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted transition-colors hover:text-ink"
          >
            {dict.admin.backToAdminCatalog}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={adminCatalogPath({ editFestivalId: edition.festivalId })}
              className="border border-line bg-bg px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface"
            >
              {dict.admin.editGeneralFestivalLink}
            </Link>
            <Link
              href={festivalHomePath({ brandSlug: edition.brandSlug, year: edition.year })}
              className="border border-line bg-bg px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
            >
              {dict.admin.viewPublicFestival}
            </Link>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[0.68rem] uppercase tracking-[0.1em] text-ink-muted">
              {dict.admin.title} · {dict.admin.editionDetailsTitle}
            </p>
            <PageHeading className="mt-1 font-display text-[clamp(2rem,5vw,3.4rem)] font-extrabold uppercase leading-[0.95] tracking-[-0.03em]">
              {edition.name} {edition.year}
            </PageHeading>
            {edition.location ? (
              <p className="mt-1 font-serif text-[1.1rem] italic text-ink-muted">
                {edition.location}
              </p>
            ) : null}
          </div>

          {siblingYears.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {siblingYears.map((y) => {
                const isCurrent = y === edition.year;
                return (
                  <Link
                    key={y}
                    href={adminEditionEditPath({ brandSlug: edition.brandSlug, year: y })}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`border px-2.5 py-1 font-mono text-[0.7rem] uppercase tracking-[0.06em] transition-colors ${
                      isCurrent
                        ? "border-acid bg-acid font-semibold text-acid-ink"
                        : "border-line bg-bg text-ink-muted hover:border-ink hover:text-ink"
                    }`}
                  >
                    {y}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>
      </section>

      {/* Edition editor tabs */}
      <div role="tablist" className="grid grid-cols-2 border-b border-line bg-bg sm:grid-cols-4">
        {tabs.map((tab, idx) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`cursor-pointer border-r border-line px-3 py-3 font-mono text-[0.74rem] uppercase tracking-[0.08em] transition-colors last:border-r-0 ${
                idx < 2 ? "border-b border-line sm:border-b-0" : ""
              } ${
                isActive
                  ? "bg-acid font-semibold text-acid-ink"
                  : "text-ink-muted hover:bg-surface hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Edition details (year, dates, edition location, lineup link) */}
      {activeTab === "details" ? (
        <form
          onSubmit={(event) => void handleSaveDetails(event)}
          className="flex flex-col gap-5 px-5 py-6 sm:px-6"
        >
          <div>
            <h2 className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink">
              {dict.admin.editionDetailsTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.05rem] italic text-ink-muted">
              {dict.admin.editionDetailsDescription}
            </p>
            <p className="mt-1.5 font-mono text-[0.68rem] text-ink-muted">
              {dict.admin.editionGeneralDataHint}{" "}
              <Link
                href={adminCatalogPath({ editFestivalId: edition.festivalId })}
                className="text-ink underline underline-offset-4 hover:text-acid"
              >
                {dict.admin.editGeneralFestivalLink} →
              </Link>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-location`}
                className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.importer.locationLabel}
              </label>
              <PlaceAutocomplete
                id={`${formId}-location`}
                value={locationQuery}
                selectedPlace={selectedPlace}
                invalid={locationInvalid}
                onInputChange={(nextValue) => {
                  setLocationQuery(nextValue);
                  setLocationInvalid(false);
                  setDetailsSaved(false);
                }}
                onSelectPlace={(place) => {
                  setSelectedPlace(place);
                  setLocationInvalid(false);
                  setDetailsSaved(false);
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-source-url`}
                className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.manage.autoSync.sourceUrlOptionalLabel}
              </label>
              <input
                id={`${formId}-source-url`}
                name="lineupSourceUrl"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={lineupSourceUrl}
                onChange={(event) => {
                  setLineupSourceUrl(event.target.value);
                  setDetailsSaved(false);
                }}
                placeholder={dict.manage.autoSync.sourceUrlPlaceholder}
                className="border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${formId}-start`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.importer.startDateLabel}
                </label>
                <input
                  id={`${formId}-start`}
                  name="startDate"
                  type="date"
                  value={startDate}
                  onChange={(event) => handleStartDateChange(event.target.value)}
                  className="border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${formId}-end`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.importer.endDateLabel}
                </label>
                <input
                  id={`${formId}-end`}
                  name="endDate"
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(event) => {
                    setEndDate(event.target.value);
                    setDetailsSaved(false);
                  }}
                  className="border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${formId}-year`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.importer.yearLabel}
                </label>
                <input
                  id={`${formId}-year`}
                  name="year"
                  type="number"
                  required
                  min={1950}
                  max={2100}
                  value={year}
                  onChange={(event) => {
                    setYear(event.target.value);
                    setDetailsSaved(false);
                  }}
                  className="border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                />
              </div>
            </div>
          </div>

          {detailsError ? (
            <p
              role="alert"
              className="border border-line-strong bg-surface px-3.5 py-2.5 font-mono text-xs text-ink"
            >
              {detailsError}
            </p>
          ) : null}

          {detailsSaved ? (
            <p
              role="status"
              className="border border-acid bg-surface px-3.5 py-2.5 font-mono text-xs uppercase tracking-[0.06em] text-ink"
            >
              {dict.admin.editionUpdated}
            </p>
          ) : null}

          <div className="flex justify-end pt-2">
            <HairlineButton type="submit" variant="acid" size="md" disabled={savingDetails}>
              {savingDetails ? dict.common.saving : dict.manage.saveDetails}
            </HairlineButton>
          </div>
        </form>
      ) : null}

      {/* TAB 2: Manage artists in this edition */}
      {activeTab === "artists" ? (
        <section className="flex flex-col">
          <div className="border-b border-line px-5 py-5 sm:px-6">
            <h2 className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink">
              {dict.manage.artistsTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.02rem] italic text-ink-muted">
              {dict.manage.artistsDescription}
            </p>

            {entries.length > 0 ? (
              <input
                type="search"
                value={artistQuery}
                onChange={(event) => setArtistQuery(event.target.value)}
                placeholder={dict.manage.filterPlaceholder}
                aria-label={dict.manage.filterAria}
                className="mt-4 w-full border border-line bg-surface px-3.5 py-2 font-sans text-sm text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
              />
            ) : null}

            {removeError ? (
              <p
                role="alert"
                className="mt-3 border border-line-strong bg-surface px-3.5 py-2 font-mono text-xs text-ink"
              >
                {removeError}
              </p>
            ) : null}

            {scheduleSavedNotice ? (
              <p
                role="status"
                className="mt-3 border border-acid bg-surface px-3.5 py-2 font-mono text-xs text-ink"
              >
                {scheduleSavedNotice}
              </p>
            ) : null}
          </div>

          {entries.length === 0 ? (
            <p className="px-5 py-8 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.manage.noArtists}
            </p>
          ) : filteredEntries.length === 0 ? (
            <p className="px-5 py-8 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.manage.noFilterMatches}
            </p>
          ) : (
            <ul>
              {filteredEntries.map((entry, idx) => {
                const isRemoving = removingId === entry.id;
                const isEditingSchedule = editingEntryId === entry.id;
                const isSavingSchedule = savingEntryId === entry.id;
                const entrySlots = parseEntrySlots(entry.slots, {
                  day: entry.day,
                  stage: entry.stage,
                  setTime: entry.setTime,
                });
                const meta = entrySlots
                  .map((slot) => formatSlotLabel(slot))
                  .filter(Boolean)
                  .join(" / ");
                return (
                  <li key={entry.id} className="border-b border-line px-5 py-3.5 sm:px-6">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted">
                          {String(idx + 1).padStart(2, "0")}
                          {entrySlots.length > 1
                            ? ` · ${dict.workspace.setsBadge(entrySlots.length)}`
                            : ""}
                          {meta ? ` · ${meta}` : ""}
                        </div>
                        <div className="mt-0.5 truncate font-display text-[1.08rem] font-extrabold leading-tight tracking-[-0.02em]">
                          {entry.billingName}
                        </div>
                        {entry.subtitle ? (
                          <div className="truncate font-serif text-[0.95rem] italic text-ink-muted">
                            {entry.subtitle}
                          </div>
                        ) : null}
                        {entry.artists.length > 0 ? (
                          <div className="truncate font-mono text-[0.62rem] uppercase tracking-[0.05em] text-ink-muted">
                            {entry.artists.map((artist) => artist.name).join(" · ")}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <HairlineButton
                          variant={isEditingSchedule ? "inverted" : "default"}
                          size="sm"
                          aria-expanded={isEditingSchedule}
                          onClick={() => openEditEntrySchedule(entry)}
                        >
                          {dict.nav.manage}
                        </HairlineButton>
                        <HairlineButton
                          variant="default"
                          size="sm"
                          disabled={isRemoving}
                          onClick={() => void handleRemoveEntry(entry.id)}
                        >
                          {isRemoving ? dict.manage.removingArtist : dict.manage.removeArtist}
                        </HairlineButton>
                      </div>
                    </div>

                    {isEditingSchedule ? (
                      <form
                        onSubmit={(event) => void handleSaveEntrySchedule(event, entry)}
                        className="mt-3 border border-line-strong bg-surface p-3.5"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-entry-billing-${entry.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.manage.entryBillingName}
                            </label>
                            <input
                              id={`${formId}-entry-billing-${entry.id}`}
                              type="text"
                              maxLength={240}
                              value={entryBillingNameDraft}
                              onChange={(event) => setEntryBillingNameDraft(event.target.value)}
                              className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-entry-subtitle-${entry.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.manage.entrySubtitle}
                            </label>
                            <input
                              id={`${formId}-entry-subtitle-${entry.id}`}
                              type="text"
                              maxLength={240}
                              value={entrySubtitleDraft}
                              onChange={(event) => setEntrySubtitleDraft(event.target.value)}
                              className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="mt-3 flex flex-col gap-1">
                          <label
                            htmlFor={`${formId}-entry-artists-${entry.id}`}
                            className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                          >
                            {dict.manage.linkedArtists}
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              id={`${formId}-entry-artists-${entry.id}`}
                              type="text"
                              value={entryArtistsCsvDraft}
                              onChange={(event) => setEntryArtistsCsvDraft(event.target.value)}
                              placeholder={dict.manage.linkedArtistsPlaceholder}
                              className="min-w-[180px] flex-1 border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                            />
                            <HairlineButton
                              type="button"
                              size="sm"
                              onClick={handleReparseEntryArtists}
                            >
                              {dict.manage.reparseArtists}
                            </HairlineButton>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-col gap-2">
                          {entrySlotsDraft.map((slot, slotIdx) => (
                            <div key={slot.id} className="flex items-end gap-2">
                              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="flex flex-col gap-1">
                                  {slotIdx === 0 ? (
                                    <label
                                      htmlFor={`${formId}-entry-day-${entry.id}-${slotIdx}`}
                                      className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                                    >
                                      {dict.importer.colDay}
                                    </label>
                                  ) : null}
                                  <input
                                    id={`${formId}-entry-day-${entry.id}-${slotIdx}`}
                                    type="text"
                                    maxLength={60}
                                    value={slot.day}
                                    onChange={(event) => {
                                      const val = event.target.value;
                                      setEntrySlotsDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === slotIdx ? { ...item, day: val } : item,
                                        ),
                                      );
                                    }}
                                    placeholder={dict.drawer.dayPlaceholder}
                                    aria-label={dict.drawer.dayAria}
                                    className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                                  />
                                </div>

                                <div className="flex flex-col gap-1">
                                  {slotIdx === 0 ? (
                                    <label
                                      htmlFor={`${formId}-entry-stage-${entry.id}-${slotIdx}`}
                                      className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                                    >
                                      {dict.importer.colStage}
                                    </label>
                                  ) : null}
                                  <input
                                    id={`${formId}-entry-stage-${entry.id}-${slotIdx}`}
                                    type="text"
                                    maxLength={80}
                                    value={slot.stage}
                                    onChange={(event) => {
                                      const val = event.target.value;
                                      setEntrySlotsDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === slotIdx ? { ...item, stage: val } : item,
                                        ),
                                      );
                                    }}
                                    placeholder={dict.drawer.stagePlaceholder}
                                    aria-label={dict.drawer.stageAria}
                                    className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                                  />
                                </div>

                                <div className="flex flex-col gap-1">
                                  {slotIdx === 0 ? (
                                    <label
                                      htmlFor={`${formId}-entry-time-${entry.id}-${slotIdx}`}
                                      className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                                    >
                                      {dict.importer.colTime}
                                    </label>
                                  ) : null}
                                  <input
                                    id={`${formId}-entry-time-${entry.id}-${slotIdx}`}
                                    type="text"
                                    maxLength={20}
                                    value={slot.setTime}
                                    onChange={(event) => {
                                      const val = event.target.value;
                                      setEntrySlotsDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === slotIdx ? { ...item, setTime: val } : item,
                                        ),
                                      );
                                    }}
                                    placeholder={dict.drawer.timePlaceholder}
                                    aria-label={dict.drawer.timeAria}
                                    className="border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                                  />
                                </div>
                              </div>
                              {entrySlotsDraft.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEntrySlotsDraft((prev) => {
                                      const remaining = prev.filter((_, i) => i !== slotIdx);
                                      return remaining.length > 0
                                        ? remaining
                                        : [
                                            {
                                              id: `slot-${Date.now()}-0`,
                                              day: "",
                                              stage: "",
                                              setTime: "",
                                            },
                                          ];
                                    })
                                  }
                                  aria-label={dict.drawer.removeSlotAria(slotIdx + 1)}
                                  className="shrink-0 cursor-pointer border border-line px-2 py-1.5 font-mono text-xs text-ink-muted hover:border-ink hover:text-ink"
                                >
                                  ×
                                </button>
                              ) : null}
                            </div>
                          ))}
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setEntrySlotsDraft((prev) => [
                                  ...prev,
                                  {
                                    id: `slot-${Date.now()}-${prev.length}`,
                                    day: "",
                                    stage: "",
                                    setTime: "",
                                  },
                                ])
                              }
                              className="cursor-pointer font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted underline underline-offset-4 hover:text-ink"
                            >
                              {dict.drawer.addSlot}
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          <HairlineButton
                            type="button"
                            size="sm"
                            onClick={() => setEditingEntryId(null)}
                          >
                            {dict.admin.cancelEdit}
                          </HairlineButton>
                          <HairlineButton
                            type="submit"
                            variant="acid"
                            size="sm"
                            disabled={isSavingSchedule}
                          >
                            {isSavingSchedule ? dict.common.saving : dict.drawer.saveSet}
                          </HairlineButton>
                        </div>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {/* TAB 3: Import new artists into this edition */}
      {activeTab === "import" ? (
        <section className="flex flex-col gap-5 px-5 py-6 sm:px-6">
          <div>
            <h2 className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.1em] text-ink">
              {dict.manage.importTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.05rem] italic text-ink-muted">
              {dict.manage.importDescription}
            </p>
          </div>

          {sharedImport?.text ? (
            <p
              role="status"
              className="border border-acid bg-surface px-3.5 py-2.5 font-mono text-xs text-ink"
            >
              {dict.importer.sharedPrefillNotice}
            </p>
          ) : null}

          <div
            className={
              rows.length > 0
                ? "grid grid-cols-1 gap-6 tablet-h:grid-cols-[minmax(0,0.85fr)_minmax(0,1.35fr)] tablet-h:items-start"
                : "flex flex-col gap-5"
            }
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor={`${formId}-raw`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.importer.rawLineupLabel}
                </label>
                <textarea
                  id={`${formId}-raw`}
                  rows={8}
                  value={rawText}
                  onChange={(event) => setRawText(event.target.value)}
                  placeholder={
                    "Mabe Fratti & Bill Orcutt\nWilliam Basinski 'Passing the Cup of Sorrows'\nBIG|BRAVE"
                  }
                  className="w-full border border-line bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <HairlineButton
                  variant="acid"
                  size="md"
                  disabled={rawText.trim().length === 0}
                  onClick={handleParse}
                >
                  {dict.importer.analyzeButton}
                </HairlineButton>

                {rows.length > 0 ? (
                  <span className="font-mono text-xs uppercase tracking-[0.06em] text-ink-muted">
                    {dict.importer.rowsReady(includedCount, rows.length)}
                  </span>
                ) : null}
              </div>

              {importError ? (
                <p
                  role="alert"
                  className="border border-line-strong bg-surface px-3.5 py-2.5 font-mono text-xs text-ink"
                >
                  {importError}
                </p>
              ) : null}

              {importSummary ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 border border-acid bg-surface px-4 py-3"
                >
                  <span className="font-mono text-xs text-ink">
                    {dict.importer.importedSummary(
                      importSummary.createdEntriesCount,
                      importSummary.newArtistsCount,
                    )}
                  </span>
                  <Link
                    href={festivalCartelPath(edition)}
                    className="border border-acid bg-acid px-3 py-1.5 font-mono text-[0.72rem] font-semibold uppercase text-acid-ink"
                  >
                    {dict.importer.viewLineup}
                  </Link>
                </div>
              ) : null}
            </div>

            {rows.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-xs uppercase tracking-[0.06em] text-ink-muted">
                  <input
                    type="checkbox"
                    checked={showScheduleColumns}
                    onChange={(event) => setShowScheduleColumns(event.target.checked)}
                  />
                  <span>{dict.importer.scheduleToggle}</span>
                </label>

                <div className="overflow-x-auto border border-line">
                  <table className="w-full border-collapse text-left font-sans text-xs">
                    <thead>
                      <tr className="border-b border-line bg-surface font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
                        <th className="px-2.5 py-2">{dict.importer.colInclude}</th>
                        <th className="px-2.5 py-2">{dict.importer.colBillingName}</th>
                        <th className="px-2.5 py-2">{dict.importer.colArtists}</th>
                        <th className="px-2.5 py-2">{dict.importer.colSubtitle}</th>
                        {showScheduleColumns ? (
                          <>
                            <th className="px-2.5 py-2">{dict.importer.colDay}</th>
                            <th className="px-2.5 py-2">{dict.importer.colStage}</th>
                            <th className="px-2.5 py-2">{dict.importer.colTime}</th>
                          </>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, idx) => (
                        <tr key={row.key} className="border-b border-line">
                          <td className="px-2.5 py-1.5">
                            <input
                              type="checkbox"
                              checked={row.included}
                              aria-label={dict.importer.includeAria(row.billingName)}
                              onChange={(event) =>
                                updateImportRow(idx, { included: event.target.checked })
                              }
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.billingName}
                              aria-label={dict.importer.billingNameRowAria(idx + 1)}
                              onChange={(event) =>
                                updateImportRow(idx, { billingName: event.target.value })
                              }
                              className="w-full min-w-[140px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.artistsCsv}
                              aria-label={dict.importer.artistsRowAria(idx + 1)}
                              onChange={(event) =>
                                updateImportRow(idx, { artistsCsv: event.target.value })
                              }
                              className="w-full min-w-[140px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.subtitle}
                              aria-label={dict.importer.subtitleRowAria(idx + 1)}
                              onChange={(event) =>
                                updateImportRow(idx, { subtitle: event.target.value })
                              }
                              className="w-full min-w-[120px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                            />
                          </td>
                          {showScheduleColumns ? (
                            <>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={row.day}
                                  aria-label={dict.importer.dayRowAria(idx + 1)}
                                  onChange={(event) =>
                                    updateImportRow(idx, { day: event.target.value })
                                  }
                                  className="w-full min-w-[90px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={row.stage}
                                  aria-label={dict.importer.stageRowAria(idx + 1)}
                                  onChange={(event) =>
                                    updateImportRow(idx, { stage: event.target.value })
                                  }
                                  className="w-full min-w-[90px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={row.setTime}
                                  aria-label={dict.importer.timeRowAria(idx + 1)}
                                  onChange={(event) =>
                                    updateImportRow(idx, { setTime: event.target.value })
                                  }
                                  className="w-full min-w-[70px] border border-line bg-bg px-2 py-1 text-ink focus:border-ink focus:outline-none"
                                />
                              </td>
                            </>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <HairlineButton
                    variant="acid"
                    size="md"
                    disabled={importing || includedCount === 0}
                    onClick={() => void handleConfirmImport()}
                  >
                    {importing
                      ? dict.importer.importing
                      : dict.importer.importEntries(includedCount)}
                  </HairlineButton>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* TAB 4: Auto-sync lineup source */}
      {activeTab === "autosync" ? (
        <FestivalAutoSyncPanel festival={edition} hasGeminiApiKey={hasGeminiApiKey} isAdmin />
      ) : null}
    </main>
  );
}
