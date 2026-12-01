"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { adminUpdateEditionAction, adminUpdateFestivalAction } from "@/actions/admin-actions";
import {
  addEditionToMyFestivalsAction,
  createFestivalAction,
  createFestivalEditionAction,
  removeEditionFromMyFestivalsAction,
} from "@/actions/festival-actions";
import { FestivalLogoField, syncFestivalLogoUpload } from "@/components/features/FestivalLogoField";
import {
  type EditableSocialLinkRow,
  FestivalSocialLinksField,
  getSocialTypeLabel,
  toEditableSocialLinkRows,
  validateEditableSocialLinkRows,
} from "@/components/features/FestivalSocialLinksField";
import { PlaceAutocomplete } from "@/components/features/PlaceAutocomplete";
import type {
  CatalogEditionItemDTO,
  CatalogFestivalDTO,
  FestivalArchiveItemDTO,
} from "@/components/features/types";
import { EmptyState } from "@/components/ui/EmptyState";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { IntentLink } from "@/components/ui/IntentLink";
import { festivalEditPath, festivalHomePath } from "@/domain/festival-routes";
import { toMediaApiUrl } from "@/domain/media-url";
import type { PlaceCandidate } from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

interface FestivalsViewProps {
  initialFestivals: FestivalArchiveItemDTO[];
  initialCatalog: CatalogFestivalDTO[];
  activeFestivalSlug: string | null;
  todayIso: string;
  isAdmin?: boolean;
}

type PanelMode =
  | "closed"
  | "catalog"
  | "create-festival"
  | "create-edition"
  | "edit-festival"
  | "edit-edition";

function isPastFestival(festival: FestivalArchiveItemDTO, todayIso: string): boolean {
  if (festival.endDate) {
    return festival.endDate < todayIso;
  }
  if (festival.startDate) {
    return festival.startDate < todayIso;
  }
  const currentYear = Number(todayIso.slice(0, 4));
  return festival.year < currentYear;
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

interface GroupedFestival {
  festivalId: string;
  name: string;
  location: string | null;
  logoPath?: string | null | undefined;
  editions: FestivalArchiveItemDTO[];
}

function groupByFestival(items: FestivalArchiveItemDTO[]): GroupedFestival[] {
  const groups = new Map<string, GroupedFestival>();
  for (const item of items) {
    const existing = groups.get(item.festivalId);
    if (existing) {
      existing.editions.push(item);
    } else {
      groups.set(item.festivalId, {
        festivalId: item.festivalId,
        name: item.name,
        location: item.location,
        logoPath: item.logoPath,
        editions: [item],
      });
    }
  }
  return Array.from(groups.values());
}

export function FestivalsView({
  initialFestivals,
  initialCatalog,
  activeFestivalSlug,
  todayIso,
  isAdmin = false,
}: FestivalsViewProps) {
  const { locale, dict } = useI18n();
  const router = useRouter();
  const formId = useId();

  const [festivals, setFestivals] = useState<FestivalArchiveItemDTO[]>(initialFestivals);
  const [catalog, setCatalog] = useState<CatalogFestivalDTO[]>(initialCatalog);

  useEffect(() => {
    setFestivals(initialFestivals);
  }, [initialFestivals]);

  useEffect(() => {
    setCatalog(initialCatalog);
  }, [initialCatalog]);
  const [panelMode, setPanelMode] = useState<PanelMode>(
    initialFestivals.length === 0 ? "catalog" : "closed",
  );
  const [catalogQuery, setCatalogQuery] = useState("");
  const [targetBrand, setTargetBrand] = useState<CatalogFestivalDTO | null>(null);
  const [targetEdition, setTargetEdition] = useState<CatalogEditionItemDTO | null>(null);
  const [togglingEditionId, setTogglingEditionId] = useState<string | null>(null);

  // Create/edit form state (shared across catalog panel modes)
  const [name, setName] = useState("");
  const [year, setYear] = useState(todayIso.slice(0, 4));
  const [locationQuery, setLocationQuery] = useState("");
  const [selectedPlace, setSelectedPlace] = useState<PlaceCandidate | null>(null);
  const [locationInvalid, setLocationInvalid] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [lineupSourceUrl, setLineupSourceUrl] = useState("");
  const [syncSchedule, setSyncSchedule] = useState<"once" | "12" | "24" | "168">("24");
  const [socialRows, setSocialRows] = useState<EditableSocialLinkRow[]>([]);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [removeExistingLogo, setRemoveExistingLogo] = useState(false);
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);

  const resetForm = () => {
    setName("");
    setYear(todayIso.slice(0, 4));
    setLocationQuery("");
    setSelectedPlace(null);
    setLocationInvalid(false);
    setStartDate("");
    setEndDate("");
    setLineupSourceUrl("");
    setSyncSchedule("24");
    setSocialRows([]);
    setPendingLogoFile(null);
    setRemoveExistingLogo(false);
    setError(null);
  };

  const openNewEditionForm = (brand: CatalogFestivalDTO) => {
    if (!isAdmin) return;
    resetForm();
    setTargetBrand(brand);
    const highestYear = brand.editions[0]?.year;
    const suggestedYear = highestYear ? String(highestYear + 1) : todayIso.slice(0, 4);
    setYear(suggestedYear);
    setPanelMode("create-edition");
  };

  const openNewFestivalForm = () => {
    if (!isAdmin) return;
    resetForm();
    setTargetBrand(null);
    setTargetEdition(null);
    if (catalogQuery.trim()) {
      setName(catalogQuery.trim());
    }
    setPanelMode("create-festival");
  };

  const openEditFestivalForm = (brand: CatalogFestivalDTO) => {
    if (!isAdmin) return;
    resetForm();
    setTargetBrand(brand);
    setTargetEdition(null);
    setName(brand.name);
    if (brand.location) {
      setLocationQuery(brand.location);
      setSelectedPlace({
        placeId: brand.locationPlaceId ?? `saved-brand-${brand.id}`,
        name: brand.location,
        province: brand.locationProvince,
        region: brand.locationRegion,
        country: brand.locationCountry,
        countryCode: brand.locationCountryCode,
        latitude: brand.locationLatitude ?? 0,
        longitude: brand.locationLongitude ?? 0,
      });
    }
    setSocialRows(toEditableSocialLinkRows(brand.socialLinks));
    setPanelMode("edit-festival");
  };

  const openEditEditionForm = (brand: CatalogFestivalDTO, edition: CatalogEditionItemDTO) => {
    if (!isAdmin) return;
    resetForm();
    setTargetBrand(brand);
    setTargetEdition(edition);
    setYear(String(edition.year));
    if (edition.location) {
      setLocationQuery(edition.location);
      setSelectedPlace({
        placeId: edition.locationPlaceId ?? `saved-edition-${edition.id}`,
        name: edition.location,
        province: edition.locationProvince ?? null,
        region: edition.locationRegion ?? null,
        country: edition.locationCountry ?? null,
        countryCode: edition.locationCountryCode ?? null,
        latitude: edition.locationLatitude ?? 0,
        longitude: edition.locationLongitude ?? 0,
      });
    }
    setStartDate(edition.startDate ?? "");
    setEndDate(edition.endDate ?? "");
    setLineupSourceUrl(edition.lineupSourceUrl ?? "");
    setPanelMode("edit-edition");
  };

  const handleEditSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || !targetBrand) return;
    setError(null);
    setCreateNotice(null);

    if (locationQuery.trim().length > 0 && !selectedPlace) {
      setLocationInvalid(true);
      setError(dict.importer.locationInvalidError);
      return;
    }

    if (panelMode === "edit-edition" && startDate && endDate && endDate < startDate) {
      setError(dict.importer.dateOrderError);
      return;
    }

    const hasLocation = locationQuery.trim().length > 0 && selectedPlace !== null;

    setSavingEdit(true);
    try {
      if (panelMode === "edit-festival") {
        const validatedSocial = validateEditableSocialLinkRows(socialRows);
        if (!validatedSocial.ok) {
          setError(dict.catalog.socialUrlInvalidError);
          return;
        }

        const isSavedPlaceholder = selectedPlace?.placeId === `saved-brand-${targetBrand.id}`;
        const res = await adminUpdateFestivalAction({
          festivalId: targetBrand.id,
          name,
          location: hasLocation ? selectedPlace.name : null,
          locationProvince: hasLocation ? selectedPlace.province : null,
          locationRegion: hasLocation ? selectedPlace.region : null,
          locationCountry: hasLocation ? selectedPlace.country : null,
          locationCountryCode: hasLocation ? selectedPlace.countryCode : null,
          locationLatitude: hasLocation ? selectedPlace.latitude : null,
          locationLongitude: hasLocation ? selectedPlace.longitude : null,
          locationPlaceId:
            hasLocation && !isSavedPlaceholder
              ? selectedPlace.placeId
              : hasLocation
                ? targetBrand.locationPlaceId
                : null,
          socialLinks: validatedSocial.links,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }

        let finalLogoPath = res.data.logoPath;
        let logoWarning: string | null = null;
        if (pendingLogoFile || removeExistingLogo) {
          const logoSync = await syncFestivalLogoUpload({
            festivalId: targetBrand.id,
            pendingFile: pendingLogoFile,
            removeExisting: removeExistingLogo,
            tooLargeMessage: dict.profile.avatarTooLargeError,
            fallbackErrorMessage: dict.errors.updateFestival,
          });
          if (logoSync.ok) {
            finalLogoPath = logoSync.logoPath;
          } else {
            logoWarning = dict.catalog.logoUploadWarning(logoSync.error);
          }
        }

        setCatalog((prev) =>
          prev
            .map((b) =>
              b.id === targetBrand.id
                ? {
                    ...b,
                    name: res.data.name,
                    location: res.data.location,
                    locationProvince: res.data.locationProvince,
                    locationRegion: res.data.locationRegion,
                    locationCountry: res.data.locationCountry,
                    locationCountryCode: res.data.locationCountryCode,
                    locationLatitude: res.data.locationLatitude,
                    locationLongitude: res.data.locationLongitude,
                    locationPlaceId: res.data.locationPlaceId,
                    logoPath: finalLogoPath,
                    socialLinks: res.data.socialLinks,
                  }
                : b,
            )
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
        setFestivals((prev) =>
          prev.map((item) =>
            item.festivalId === targetBrand.id
              ? {
                  ...item,
                  name: res.data.name,
                  logoPath: finalLogoPath,
                  socialLinks: res.data.socialLinks,
                }
              : item,
          ),
        );
        setCreateNotice(logoWarning ?? dict.admin.festivalUpdated);
      } else if (panelMode === "edit-edition" && targetEdition) {
        const isSavedPlaceholder = selectedPlace?.placeId === `saved-edition-${targetEdition.id}`;
        const res = await adminUpdateEditionAction({
          editionId: targetEdition.id,
          year: Number(year),
          location: hasLocation ? selectedPlace.name : null,
          locationProvince: hasLocation ? selectedPlace.province : null,
          locationRegion: hasLocation ? selectedPlace.region : null,
          locationCountry: hasLocation ? selectedPlace.country : null,
          locationCountryCode: hasLocation ? selectedPlace.countryCode : null,
          locationLatitude: hasLocation ? selectedPlace.latitude : null,
          locationLongitude: hasLocation ? selectedPlace.longitude : null,
          locationPlaceId:
            hasLocation && !isSavedPlaceholder
              ? selectedPlace.placeId
              : hasLocation
                ? (targetEdition.locationPlaceId ?? null)
                : null,
          startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`) : null,
          endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`) : null,
          lineupSourceUrl: lineupSourceUrl.trim() || null,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setCatalog((prev) =>
          prev.map((b) =>
            b.id === targetBrand.id
              ? {
                  ...b,
                  editions: b.editions
                    .map((ed) =>
                      ed.id === targetEdition.id
                        ? {
                            ...ed,
                            year: res.data.year,
                            location: res.data.location,
                            locationProvince: res.data.locationProvince,
                            locationRegion: res.data.locationRegion,
                            locationCountry: res.data.locationCountry,
                            locationCountryCode: res.data.locationCountryCode,
                            locationLatitude: res.data.locationLatitude,
                            locationLongitude: res.data.locationLongitude,
                            locationPlaceId: res.data.locationPlaceId,
                            startDate: res.data.startDate,
                            endDate: res.data.endDate,
                            lineupSourceUrl: res.data.lineupSourceUrl,
                          }
                        : ed,
                    )
                    .sort((a, bEd) => bEd.year - a.year),
                }
              : b,
          ),
        );
        setFestivals((prev) =>
          prev.map((item) =>
            item.id === targetEdition.id
              ? {
                  ...item,
                  year: res.data.year,
                  location: res.data.location,
                  startDate: res.data.startDate,
                  endDate: res.data.endDate,
                }
              : item,
          ),
        );
        setCreateNotice(dict.admin.editionUpdated);
      }

      setPanelMode("catalog");
      resetForm();
      setTargetBrand(null);
      setTargetEdition(null);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    const yearMatch = nextStart.match(/^(\d{4})-/);
    if (yearMatch?.[1]) {
      setYear(yearMatch[1]);
    }
    if (endDate && nextStart && endDate < nextStart) {
      setEndDate("");
    }
  };

  const handleAddFromCatalog = async (edition: CatalogEditionItemDTO) => {
    setError(null);
    setTogglingEditionId(edition.id);
    try {
      const res = await addEditionToMyFestivalsAction(edition.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFestivals((prev) => (prev.some((f) => f.id === res.data.id) ? prev : [res.data, ...prev]));
      setCatalog((prev) =>
        prev.map((brand) =>
          brand.id === edition.festivalId
            ? {
                ...brand,
                editions: brand.editions.map((ed) =>
                  ed.id === edition.id
                    ? { ...ed, isAdded: true, followersCount: ed.followersCount + 1 }
                    : ed,
                ),
              }
            : brand,
        ),
      );
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setTogglingEditionId(null);
    }
  };

  const handleRemoveFromMine = async (editionId: string, festivalId: string) => {
    setError(null);
    setTogglingEditionId(editionId);
    try {
      const res = await removeEditionFromMyFestivalsAction(editionId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFestivals((prev) => prev.filter((f) => f.id !== editionId));
      setCatalog((prev) =>
        prev.map((brand) =>
          brand.id === festivalId
            ? {
                ...brand,
                editions: brand.editions.map((ed) =>
                  ed.id === editionId
                    ? {
                        ...ed,
                        isAdded: false,
                        followersCount: Math.max(0, ed.followersCount - 1),
                      }
                    : ed,
                ),
              }
            : brand,
        ),
      );
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setTogglingEditionId(null);
    }
  };

  const handleCreateSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;
    setError(null);
    setCreateNotice(null);

    const isNewEdition = panelMode === "create-edition" && targetBrand !== null;

    if (!isNewEdition) {
      if (locationQuery.trim().length > 0 && !selectedPlace) {
        setLocationInvalid(true);
        setError(dict.importer.locationInvalidError);
        return;
      }

      const validatedSocial = validateEditableSocialLinkRows(socialRows);
      if (!validatedSocial.ok) {
        setError(dict.catalog.socialUrlInvalidError);
        return;
      }

      setCreating(true);
      try {
        const hasLocation = locationQuery.trim().length > 0 && selectedPlace !== null;
        const res = await createFestivalAction({
          name,
          location: hasLocation ? selectedPlace.name : null,
          locationProvince: hasLocation ? selectedPlace.province : null,
          locationRegion: hasLocation ? selectedPlace.region : null,
          locationCountry: hasLocation ? selectedPlace.country : null,
          locationCountryCode: hasLocation ? selectedPlace.countryCode : null,
          locationLatitude: hasLocation ? selectedPlace.latitude : null,
          locationLongitude: hasLocation ? selectedPlace.longitude : null,
          locationPlaceId: hasLocation ? selectedPlace.placeId : null,
          ...(validatedSocial.links.length > 0 ? { socialLinks: validatedSocial.links } : {}),
        });

        if (!res.ok) {
          setError(res.error);
          return;
        }

        let createdBrand: CatalogFestivalDTO = res.data;
        let logoWarning: string | null = null;
        if (pendingLogoFile) {
          const logoSync = await syncFestivalLogoUpload({
            festivalId: res.data.id,
            pendingFile: pendingLogoFile,
            removeExisting: false,
            tooLargeMessage: dict.profile.avatarTooLargeError,
            fallbackErrorMessage: dict.errors.updateFestival,
          });
          if (logoSync.ok) {
            createdBrand = { ...createdBrand, logoPath: logoSync.logoPath };
          } else {
            logoWarning = dict.catalog.logoUploadWarning(logoSync.error);
          }
        }

        setCatalog((prev) =>
          [...prev.filter((b) => b.id !== createdBrand.id), createdBrand].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
        const trimmedSearch = catalogQuery.trim().toLowerCase();
        if (
          trimmedSearch &&
          !createdBrand.name.toLowerCase().includes(trimmedSearch) &&
          !(createdBrand.location?.toLowerCase().includes(trimmedSearch) ?? false)
        ) {
          setCatalogQuery("");
        }
        setPanelMode("catalog");
        resetForm();
        setCreateNotice(logoWarning ?? dict.catalog.festivalCreatedNotice(createdBrand.name));
        router.refresh();
      } catch {
        setError(dict.common.unexpectedError);
      } finally {
        setCreating(false);
      }
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      setError(dict.importer.dateOrderError);
      return;
    }

    const trimmedUrl = lineupSourceUrl.trim();
    const autoSyncEnabled = trimmedUrl.length > 0 && syncSchedule !== "once";
    const syncIntervalHours = syncSchedule === "once" ? 24 : Number(syncSchedule);

    setCreating(true);
    try {
      const res = await createFestivalEditionAction({
        festivalId: targetBrand.id,
        year: Number(year),
        startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`) : null,
        endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`) : null,
        lineupSourceUrl: trimmedUrl || null,
        autoSyncEnabled,
        syncIntervalHours,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      const createdItem: FestivalArchiveItemDTO = {
        id: res.data.id,
        festivalId: res.data.festivalId,
        brandSlug: res.data.brandSlug,
        slug: res.data.slug,
        name: res.data.name,
        year: res.data.year,
        location: res.data.location,
        startDate: startDate || null,
        endDate: endDate || null,
        entriesCount: res.data.initialEntriesCount,
        logoPath: targetBrand.logoPath ?? null,
        socialLinks: targetBrand.socialLinks ?? [],
      };
      setFestivals((prev) => [createdItem, ...prev]);

      // Update local catalog immediately
      const newCatalogEdition: CatalogEditionItemDTO = {
        id: res.data.id,
        festivalId: res.data.festivalId,
        slug: res.data.slug,
        year: res.data.year,
        location: res.data.location,
        startDate: startDate || null,
        endDate: endDate || null,
        entriesCount: res.data.initialEntriesCount,
        followersCount: 1,
        isAdded: true,
      };
      setCatalog((prev) =>
        prev.map((b) =>
          b.id === res.data.festivalId
            ? {
                ...b,
                editions: [newCatalogEdition, ...b.editions].sort((a, bEd) => bEd.year - a.year),
              }
            : b,
        ),
      );

      setPanelMode("closed");
      resetForm();
      setTargetBrand(null);
      if (res.data.initialSyncError) {
        setCreateNotice(dict.manage.autoSync.initialImportWarning(res.data.initialSyncError));
      } else if (res.data.initialEntriesCount > 0) {
        setCreateNotice(
          dict.importer.importedSummary(
            res.data.initialEntriesCount,
            res.data.initialNewArtistsCount,
          ),
        );
      }
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setCreating(false);
    }
  };

  const upcoming = festivals
    .filter((fest) => !isPastFestival(fest, todayIso))
    .sort((a, b) => {
      const aKey = a.startDate ?? `${a.year}-99-99`;
      const bKey = b.startDate ?? `${b.year}-99-99`;
      return aKey.localeCompare(bKey);
    });

  const past = festivals
    .filter((fest) => isPastFestival(fest, todayIso))
    .sort((a, b) => {
      const aKey = a.endDate ?? a.startDate ?? `${a.year}-00-00`;
      const bKey = b.endDate ?? b.startDate ?? `${b.year}-00-00`;
      return bKey.localeCompare(aKey);
    });

  const filteredCatalog = catalogQuery.trim()
    ? catalog.filter((brand) => {
        const needle = catalogQuery.trim().toLowerCase();
        return (
          brand.name.toLowerCase().includes(needle) ||
          (brand.location?.toLowerCase().includes(needle) ?? false) ||
          brand.editions.some((ed) => String(ed.year).includes(needle))
        );
      })
    : catalog;

  const renderSectionList = (items: FestivalArchiveItemDTO[], isPast: boolean) => {
    const groups = groupByFestival(items);
    return (
      <ul>
        {groups.map((group, groupIndex) => {
          if (group.editions.length === 1) {
            const fest = group.editions[0];
            if (!fest) return null;
            const isActive = fest.slug === activeFestivalSlug;
            const formattedDates = formatDateRange(fest.startDate, fest.endDate, fest.year, locale);
            return (
              <li key={fest.id} className="border-b border-line">
                <div
                  className={`flex items-start justify-between gap-3 px-5 py-4 transition-colors hover:bg-surface-elevated sm:px-6 ${
                    isActive ? "border-l-4 border-l-acid bg-surface pl-4 sm:pl-5" : ""
                  } ${isPast ? "opacity-80 hover:opacity-100" : ""}`}
                >
                  <Link
                    href={festivalHomePath({ brandSlug: fest.brandSlug, year: fest.year })}
                    className="flex min-w-0 flex-1 items-start gap-3"
                  >
                    {fest.logoPath ? (
                      <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center border border-line bg-bg p-1">
                        {/* biome-ignore lint/performance/noImgElement: dynamic local/blob media route */}
                        <img
                          src={toMediaApiUrl(fest.logoPath) ?? undefined}
                          alt=""
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
                        <span>{String(groupIndex + 1).padStart(2, "0")}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formattedDates}</span>
                      </div>
                      <div className="mt-1 font-display text-[1.28rem] font-extrabold uppercase leading-tight tracking-[-0.02em] text-ink">
                        {fest.name} {fest.year}
                      </div>
                      {fest.location ? (
                        <p className="mt-0.5 font-serif text-[1.02rem] italic text-ink-muted">
                          {fest.location}
                        </p>
                      ) : null}
                    </div>
                  </Link>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={festivalHomePath({ brandSlug: fest.brandSlug, year: fest.year })}
                        className={
                          isActive
                            ? "border border-acid bg-acid px-2 py-0.5 font-mono text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                            : "border border-line px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted hover:border-ink hover:text-ink"
                        }
                      >
                        {isActive ? dict.settings.activeBadge : dict.festivals.openAction}
                      </Link>
                      <button
                        type="button"
                        disabled={togglingEditionId === fest.id}
                        onClick={() => void handleRemoveFromMine(fest.id, fest.festivalId)}
                        className="cursor-pointer border border-line px-2 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink disabled:opacity-40"
                      >
                        {dict.catalog.removeFromMine}
                      </button>
                    </div>
                    <span className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
                      {dict.workspace.artistsBadgeShort(fest.entriesCount)}
                    </span>
                  </div>
                </div>
              </li>
            );
          }

          return (
            <li
              key={group.festivalId}
              className={`border-b border-line ${isPast ? "opacity-85" : ""}`}
            >
              <div className="flex items-start gap-3 px-5 pt-4 pb-2 sm:px-6">
                {group.logoPath ? (
                  <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center border border-line bg-bg p-1">
                    {/* biome-ignore lint/performance/noImgElement: dynamic local/blob media route */}
                    <img
                      src={toMediaApiUrl(group.logoPath) ?? undefined}
                      alt=""
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
                    <span>{String(groupIndex + 1).padStart(2, "0")}</span>
                    <span aria-hidden="true">·</span>
                    <span>{dict.catalog.editionCount(group.editions.length)}</span>
                  </div>
                  <div className="mt-1 font-display text-[1.28rem] font-extrabold uppercase leading-tight tracking-[-0.02em] text-ink">
                    {group.name}
                  </div>
                  {group.location ? (
                    <p className="mt-0.5 font-serif text-[1.02rem] italic text-ink-muted">
                      {group.location}
                    </p>
                  ) : null}
                </div>
              </div>

              <ul className="border-t border-line bg-surface">
                {group.editions.map((ed) => {
                  const isActive = ed.slug === activeFestivalSlug;
                  const formattedDates = formatDateRange(ed.startDate, ed.endDate, ed.year, locale);
                  return (
                    <li
                      key={ed.id}
                      className={`flex items-center justify-between gap-3 border-b border-line px-5 py-2.5 last:border-b-0 sm:px-6 ${
                        isActive ? "border-l-4 border-l-acid pl-4 sm:pl-5" : ""
                      }`}
                    >
                      <Link
                        href={festivalHomePath({ brandSlug: ed.brandSlug, year: ed.year })}
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5"
                      >
                        <span className="font-mono text-sm font-semibold text-ink">{ed.year}</span>
                        {formattedDates !== String(ed.year) ? (
                          <span className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
                            {formattedDates}
                          </span>
                        ) : null}
                        <span className="font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted">
                          {dict.workspace.artistsBadgeShort(ed.entriesCount)}
                        </span>
                      </Link>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Link
                          href={festivalHomePath({ brandSlug: ed.brandSlug, year: ed.year })}
                          className={
                            isActive
                              ? "border border-acid bg-acid px-2 py-0.5 font-mono text-[0.64rem] font-semibold uppercase tracking-[0.08em] text-acid-ink"
                              : "border border-line px-2 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.08em] text-ink-muted hover:border-ink hover:text-ink"
                          }
                        >
                          {isActive ? dict.settings.activeBadge : dict.festivals.openAction}
                        </Link>
                        <button
                          type="button"
                          disabled={togglingEditionId === ed.id}
                          onClick={() => void handleRemoveFromMine(ed.id, ed.festivalId)}
                          className="cursor-pointer border border-line px-2 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink disabled:opacity-40"
                        >
                          {dict.catalog.removeFromMine}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <main className="w-full">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-4 py-6 sm:px-6">
        <div>
          <h1
            data-page-heading
            className="font-display text-[clamp(2rem,6vw,3.4rem)] font-extrabold uppercase leading-[0.95] tracking-[-0.03em]"
          >
            {dict.festivals.title}
          </h1>
          <p className="mt-2 font-serif text-[1.15rem] italic text-ink-muted">
            {dict.festivals.subtitle}
          </p>
        </div>

        <HairlineButton
          variant={panelMode !== "closed" ? "default" : "acid"}
          size="md"
          onClick={() => {
            setError(null);
            setPanelMode((prev) => (prev === "closed" ? "catalog" : "closed"));
          }}
        >
          {panelMode !== "closed" ? dict.catalog.closePanel : dict.catalog.addFestivalButton}
        </HairlineButton>
      </div>

      {/* PANEL 1: Shared Catalog Explorer */}
      {panelMode === "catalog" ? (
        <section
          aria-label={dict.catalog.catalogTitle}
          className="border-b border-line-strong bg-surface"
        >
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink">
                  {dict.catalog.catalogTitle}
                </h2>
                <p className="mt-1 font-serif text-[1rem] italic text-ink-muted">
                  {isAdmin ? dict.catalog.catalogSubtitle : dict.catalog.catalogSubtitleUser}
                </p>
              </div>
              {isAdmin ? (
                <HairlineButton variant="acid" size="sm" onClick={openNewFestivalForm}>
                  {dict.catalog.createNewFestivalButton}
                </HairlineButton>
              ) : null}
            </div>

            <input
              type="search"
              aria-label={dict.catalog.searchLabel}
              value={catalogQuery}
              onChange={(event) => setCatalogQuery(event.target.value)}
              placeholder={dict.catalog.searchPlaceholder}
              className="mt-3 w-full border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-acid focus:outline-none"
            />
          </div>

          {filteredCatalog.length > 0 ? (
            <ul className="max-h-[380px] overflow-y-auto">
              {filteredCatalog.map((brand) => (
                <li
                  key={brand.id}
                  className="border-b border-line px-5 py-3.5 last:border-b-0 sm:px-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {brand.logoPath ? (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center border border-line bg-bg p-0.5">
                          {/* biome-ignore lint/performance/noImgElement: dynamic local/blob media route */}
                          <img
                            src={toMediaApiUrl(brand.logoPath) ?? undefined}
                            alt=""
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                      ) : null}
                      <div>
                        <span className="font-display text-base font-extrabold uppercase tracking-[-0.02em] text-ink">
                          {brand.name}
                        </span>
                        {brand.location ? (
                          <span className="ml-2 font-serif text-[0.98rem] italic text-ink-muted">
                            {brand.location}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {isAdmin ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditFestivalForm(brand)}
                          className="cursor-pointer border border-line bg-bg px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                        >
                          {dict.catalog.editFestivalButton}
                        </button>
                        <button
                          type="button"
                          onClick={() => openNewEditionForm(brand)}
                          className="cursor-pointer border border-line bg-bg px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                        >
                          {dict.catalog.newEditionButton}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {brand.socialLinks && brand.socialLinks.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {brand.socialLinks.map((link) => (
                        <a
                          key={`${link.type}-${link.url}`}
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center border border-line bg-bg px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                        >
                          {getSocialTypeLabel(link.type, dict)} ↗
                        </a>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {brand.editions.length === 0 ? (
                      <span className="font-mono text-[0.66rem] uppercase tracking-[0.06em] text-ink-muted">
                        {dict.catalog.noEditionsYet}
                      </span>
                    ) : null}
                    {brand.editions.map((ed) => {
                      const isBusy = togglingEditionId === ed.id;
                      return (
                        <div key={ed.id} className="inline-flex items-stretch">
                          {ed.isAdded ? (
                            <span className="inline-flex items-center gap-2 border border-acid bg-acid px-2.5 py-1 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-acid-ink">
                              <span>{ed.year}</span>
                              <span>{dict.catalog.addedBadge}</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAddFromCatalog(ed)}
                              className="inline-flex cursor-pointer items-center gap-2 border border-line bg-bg px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-acid hover:bg-acid hover:font-semibold hover:text-acid-ink disabled:opacity-50"
                            >
                              <span>{ed.year}</span>
                              <span className="text-[0.62rem] opacity-75">
                                {dict.workspace.artistsBadgeShort(ed.entriesCount)}
                              </span>
                              <span>{dict.catalog.addEditionAction}</span>
                            </button>
                          )}
                          {isAdmin ? (
                            <button
                              type="button"
                              title={dict.catalog.editEditionTitle(brand.name, ed.year)}
                              onClick={() => openEditEditionForm(brand, ed)}
                              className="cursor-pointer border border-l-0 border-line bg-bg px-2 py-1 font-mono text-[0.64rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                            >
                              {dict.catalog.editEditionButton}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
              <p className="font-serif text-[1.02rem] italic text-ink-muted">
                {isAdmin ? dict.catalog.notFoundPrompt : dict.catalog.notFoundUserPrompt}
              </p>
              {isAdmin ? (
                <HairlineButton variant="acid" size="sm" onClick={openNewFestivalForm}>
                  {dict.catalog.createNewFestivalButton}
                </HairlineButton>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {/* PANEL 2: Create New Festival or New Edition */}
      {isAdmin && (panelMode === "create-festival" || panelMode === "create-edition") ? (
        <section className="border-b border-line-strong bg-surface px-5 py-5 sm:px-6">
          <form
            aria-labelledby={`${formId}-create-panel-heading`}
            onSubmit={(event) => void handleCreateSubmit(event)}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2
                  id={`${formId}-create-panel-heading`}
                  className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink"
                >
                  {panelMode === "create-edition" && targetBrand
                    ? dict.catalog.createEditionTitle(targetBrand.name)
                    : dict.festivals.createSubmit}
                </h2>
                {panelMode === "create-edition" && targetBrand?.location ? (
                  <p className="mt-0.5 font-serif text-[0.98rem] italic text-ink-muted">
                    {targetBrand.location}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setPanelMode("catalog");
                }}
                className="cursor-pointer font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted underline underline-offset-4 hover:text-ink"
              >
                {dict.catalog.backToCatalog}
              </button>
            </div>

            {panelMode === "create-festival" ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`${formId}-name`}
                      className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                    >
                      {dict.importer.nameLabel}
                    </label>
                    <input
                      id={`${formId}-name`}
                      name="name"
                      type="text"
                      required
                      maxLength={120}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder={dict.importer.namePlaceholder}
                      className="border border-line bg-bg px-3 py-2 font-sans text-sm text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`${formId}-location`}
                      className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                    >
                      {dict.catalog.cityLabel}
                    </label>
                    <PlaceAutocomplete
                      id={`${formId}-location`}
                      value={locationQuery}
                      selectedPlace={selectedPlace}
                      invalid={locationInvalid}
                      onInputChange={(nextValue) => {
                        setLocationQuery(nextValue);
                        setLocationInvalid(false);
                      }}
                      onSelectPlace={(place) => {
                        setSelectedPlace(place);
                        setLocationInvalid(false);
                      }}
                    />
                  </div>
                </div>

                <FestivalLogoField
                  pendingFile={pendingLogoFile}
                  disabled={creating}
                  onSelectFile={(file) => {
                    setPendingLogoFile(file);
                    setRemoveExistingLogo(false);
                  }}
                  onClearLogo={() => {
                    setPendingLogoFile(null);
                    setRemoveExistingLogo(false);
                  }}
                />

                <FestivalSocialLinksField rows={socialRows} onChange={setSocialRows} />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
                  <div className="flex min-w-0 flex-col gap-1">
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
                      className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                    />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1">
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
                      onChange={(event) => setEndDate(event.target.value)}
                      className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                    />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1">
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
                      onChange={(event) => setYear(event.target.value)}
                      className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-lineup-url`}
                    className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.manage.autoSync.sourceUrlOptionalLabel}
                  </label>
                  <input
                    id={`${formId}-lineup-url`}
                    name="lineupSourceUrl"
                    type="url"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={lineupSourceUrl}
                    onChange={(event) => setLineupSourceUrl(event.target.value)}
                    placeholder={dict.manage.autoSync.sourceUrlPlaceholder}
                    className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-sync-schedule`}
                    className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.manage.autoSync.intervalLabel}
                  </label>
                  <select
                    id={`${formId}-sync-schedule`}
                    name="syncSchedule"
                    value={syncSchedule}
                    disabled={lineupSourceUrl.trim().length === 0}
                    onChange={(event) =>
                      setSyncSchedule(event.target.value as "once" | "12" | "24" | "168")
                    }
                    className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none disabled:opacity-50"
                  >
                    <option value="once">{dict.manage.autoSync.intervalOnce}</option>
                    <option value="12">{dict.manage.autoSync.intervalHours(12)}</option>
                    <option value="24">{dict.manage.autoSync.intervalDays(1)}</option>
                    <option value="168">{dict.manage.autoSync.intervalWeek}</option>
                  </select>
                </div>
              </div>
            )}

            {error ? (
              <p
                role="alert"
                className="mt-3 border border-line-strong bg-bg px-3 py-2 font-mono text-xs text-ink"
              >
                {error}
              </p>
            ) : null}

            <div className="mt-4 flex justify-end">
              <HairlineButton
                type="submit"
                variant="acid"
                size="md"
                disabled={creating || (panelMode === "create-festival" && name.trim().length === 0)}
              >
                {creating
                  ? panelMode === "create-edition" && lineupSourceUrl.trim().length > 0
                    ? dict.manage.autoSync.creatingAndImporting
                    : dict.importer.creating
                  : panelMode === "create-edition"
                    ? dict.catalog.createEditionSubmit
                    : dict.festivals.createSubmit}
              </HairlineButton>
            </div>
          </form>
        </section>
      ) : null}

      {/* PANEL 3: Edit Festival Brand or Annual Edition (Admin only) */}
      {isAdmin && targetBrand && (panelMode === "edit-festival" || panelMode === "edit-edition") ? (
        <section className="border-b border-line-strong bg-surface px-5 py-5 sm:px-6">
          <form
            aria-labelledby={`${formId}-edit-panel-heading`}
            onSubmit={(event) => void handleEditSubmit(event)}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2
                id={`${formId}-edit-panel-heading`}
                className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink"
              >
                {panelMode === "edit-edition" && targetEdition
                  ? dict.catalog.editEditionTitle(targetBrand.name, targetEdition.year)
                  : dict.catalog.editFestivalTitle(targetBrand.name)}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                {panelMode === "edit-edition" && targetEdition ? (
                  <IntentLink
                    href={festivalEditPath({
                      brandSlug: targetBrand.slug,
                      year: targetEdition.year,
                    })}
                    className="border border-line bg-bg px-2.5 py-1 font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink"
                  >
                    {dict.catalog.openLineupEditor}
                  </IntentLink>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setPanelMode("catalog");
                  }}
                  className="cursor-pointer font-mono text-[0.68rem] uppercase tracking-[0.06em] text-ink-muted underline underline-offset-4 hover:text-ink"
                >
                  {dict.catalog.backToCatalog}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {panelMode === "edit-festival" ? (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-edit-name`}
                    className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.importer.nameLabel}
                  </label>
                  <input
                    id={`${formId}-edit-name`}
                    name="name"
                    type="text"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={dict.importer.namePlaceholder}
                    className="border border-line bg-bg px-3 py-2 font-sans text-sm text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${formId}-edit-location`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.importer.locationLabel}
                </label>
                <PlaceAutocomplete
                  id={`${formId}-edit-location`}
                  value={locationQuery}
                  selectedPlace={selectedPlace}
                  invalid={locationInvalid}
                  onInputChange={(nextValue) => {
                    setLocationQuery(nextValue);
                    setLocationInvalid(false);
                  }}
                  onSelectPlace={(place) => {
                    setSelectedPlace(place);
                    setLocationInvalid(false);
                  }}
                />
              </div>

              {panelMode === "edit-festival" ? (
                <div className="flex flex-col gap-4 sm:col-span-2">
                  <FestivalLogoField
                    existingLogoPath={targetBrand.logoPath ?? null}
                    pendingFile={pendingLogoFile}
                    markedForRemoval={removeExistingLogo}
                    disabled={savingEdit}
                    onSelectFile={(file) => {
                      setPendingLogoFile(file);
                      setRemoveExistingLogo(false);
                    }}
                    onClearLogo={() => {
                      if (pendingLogoFile) {
                        setPendingLogoFile(null);
                      } else {
                        setRemoveExistingLogo(true);
                      }
                    }}
                  />

                  <FestivalSocialLinksField rows={socialRows} onChange={setSocialRows} />
                </div>
              ) : null}

              {panelMode === "edit-edition" ? (
                <>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`${formId}-edit-lineup-url`}
                      className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                    >
                      {dict.manage.autoSync.sourceUrlOptionalLabel}
                    </label>
                    <input
                      id={`${formId}-edit-lineup-url`}
                      name="lineupSourceUrl"
                      type="url"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={lineupSourceUrl}
                      onChange={(event) => setLineupSourceUrl(event.target.value)}
                      placeholder={dict.manage.autoSync.sourceUrlPlaceholder}
                      className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <label
                        htmlFor={`${formId}-edit-start`}
                        className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                      >
                        {dict.importer.startDateLabel}
                      </label>
                      <input
                        id={`${formId}-edit-start`}
                        name="startDate"
                        type="date"
                        value={startDate}
                        onChange={(event) => handleStartDateChange(event.target.value)}
                        className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                      />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1">
                      <label
                        htmlFor={`${formId}-edit-end`}
                        className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                      >
                        {dict.importer.endDateLabel}
                      </label>
                      <input
                        id={`${formId}-edit-end`}
                        name="endDate"
                        type="date"
                        min={startDate || undefined}
                        value={endDate}
                        onChange={(event) => setEndDate(event.target.value)}
                        className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                      />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1">
                      <label
                        htmlFor={`${formId}-edit-year`}
                        className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted"
                      >
                        {dict.importer.yearLabel}
                      </label>
                      <input
                        id={`${formId}-edit-year`}
                        name="year"
                        type="number"
                        required
                        min={1950}
                        max={2100}
                        value={year}
                        onChange={(event) => setYear(event.target.value)}
                        className="w-full min-w-0 border border-line bg-bg px-2.5 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {error ? (
              <p
                role="alert"
                className="mt-3 border border-line-strong bg-bg px-3 py-2 font-mono text-xs text-ink"
              >
                {error}
              </p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <HairlineButton
                type="button"
                size="md"
                onClick={() => {
                  setError(null);
                  setPanelMode("catalog");
                }}
              >
                {dict.admin.cancelEdit}
              </HairlineButton>
              <HairlineButton
                type="submit"
                variant="acid"
                size="md"
                disabled={savingEdit || (panelMode === "edit-festival" && name.trim().length === 0)}
              >
                {savingEdit ? dict.common.saving : dict.manage.saveDetails}
              </HairlineButton>
            </div>
          </form>
        </section>
      ) : null}

      {error && panelMode === "closed" ? (
        <div
          role="alert"
          className="border-b border-line-strong bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {error}
        </div>
      ) : null}

      {createNotice ? (
        <div
          role="status"
          className="border-b border-acid bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {createNotice}
        </div>
      ) : null}

      {festivals.length === 0 ? (
        <EmptyState
          title={dict.festivals.emptyTitle}
          description={
            isAdmin ? dict.festivals.emptyDescription : dict.festivals.emptyDescriptionUser
          }
        />
      ) : (
        <div className="grid grid-cols-1 tablet-h:grid-cols-2">
          <section
            aria-labelledby="festivals-upcoming-heading"
            className="tablet-h:border-r tablet-h:border-line"
          >
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
              <h2 id="festivals-upcoming-heading" className="font-semibold text-ink">
                {dict.festivals.upcomingTitle}
              </h2>
              <span className="text-ink-muted">{upcoming.length}</span>
            </div>
            {upcoming.length > 0 ? (
              renderSectionList(upcoming, false)
            ) : (
              <p className="border-b border-line px-5 py-5 font-serif text-[1.02rem] italic text-ink-muted sm:px-6">
                {dict.festivals.emptyUpcoming}
              </p>
            )}
          </section>

          <section aria-labelledby="festivals-past-heading">
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.1em] sm:px-6">
              <h2 id="festivals-past-heading" className="font-semibold text-ink-muted">
                {dict.festivals.pastTitle}
              </h2>
              <span className="text-ink-muted">{past.length}</span>
            </div>
            {past.length > 0 ? (
              renderSectionList(past, true)
            ) : (
              <p className="border-b border-line px-5 py-5 font-serif text-[1.02rem] italic text-ink-muted sm:px-6">
                {dict.festivals.emptyPast}
              </p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
