import { notFound } from "next/navigation";
import { AdminEditionEditorView } from "@/components/features/AdminEditionEditorView";
import type { FestivalEditDTO } from "@/components/features/types";
import { resolveSharedImport } from "@/domain/shared-import";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requirePageAdmin } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import { getCachedEditionForEditByBrandAndYear } from "@/server/services/cached-queries";
import { listFestivalEntries } from "@/server/services/entries";
import { getEditionWithSiblingYears } from "@/server/services/festivals";
import { parsePendingLineupDiff } from "@/server/services/lineup-sync";
import { toLineupEntryDTO } from "@/server/services/mappers";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

interface AdminEditionEditPageProps {
  params: Promise<{ brandSlug: string; year: string }>;
  searchParams: Promise<{ sharedText?: string; sharedUrl?: string }>;
}

export default async function AdminEditionEditPage({
  params,
  searchParams,
}: AdminEditionEditPageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);
  if (!Number.isInteger(year) || year < 1950 || year > 2100) {
    notFound();
  }

  const [admin, { locale }, edition, sharedParams] = await Promise.all([
    requirePageAdmin(),
    getServerDictionary(),
    getCachedEditionForEditByBrandAndYear(brandSlug, year),
    searchParams,
  ]);

  if (!edition) {
    notFound();
  }

  const [localizedLocation, rawEntries, existingYears] = await Promise.all([
    getLocalizedPlaceName(edition.locationPlaceId, getPlacesApiLanguage(locale), edition.location),
    listFestivalEntries(admin.id, edition.id),
    getEditionWithSiblingYears(edition.id),
  ]);

  const parsedPendingDiff = parsePendingLineupDiff(edition.pendingLineupDiff);

  const activeEdit: FestivalEditDTO = {
    id: edition.id,
    festivalId: edition.festival.id,
    brandSlug: edition.festival.slug,
    slug: edition.slug,
    name: edition.festival.name,
    year: edition.year,
    location: localizedLocation,
    locationProvince: edition.locationProvince,
    locationRegion: edition.locationRegion,
    locationCountry: edition.locationCountry,
    locationCountryCode: edition.locationCountryCode,
    locationLatitude: edition.locationLatitude,
    locationLongitude: edition.locationLongitude,
    locationPlaceId: edition.locationPlaceId,
    startDate: edition.startDate ? edition.startDate.toISOString().slice(0, 10) : null,
    endDate: edition.endDate ? edition.endDate.toISOString().slice(0, 10) : null,
    lineupSourceUrl: edition.lineupSourceUrl,
    autoSyncEnabled: edition.autoSyncEnabled,
    autoSyncMode: edition.autoSyncMode,
    syncIntervalHours: edition.syncIntervalHours,
    lastLineupSyncAt: edition.lastLineupSyncAt ? edition.lastLineupSyncAt.toISOString() : null,
    lastLineupSyncError: edition.lastLineupSyncError,
    pendingLineupDiff: parsedPendingDiff ?? null,
    existingYears,
  };

  const sharedImport = resolveSharedImport({
    ...(sharedParams.sharedText ? { text: sharedParams.sharedText } : {}),
    ...(sharedParams.sharedUrl ? { url: sharedParams.sharedUrl } : {}),
  });
  if (sharedImport?.url) {
    activeEdit.lineupSourceUrl = sharedImport.url;
  }

  const hasGeminiApiKey = Boolean(process.env.GEMINI_API_KEY?.trim());

  return (
    <AdminEditionEditorView
      key={activeEdit.id}
      edition={activeEdit}
      initialEntries={rawEntries.map(toLineupEntryDTO)}
      hasGeminiApiKey={hasGeminiApiKey}
      sharedImport={sharedImport}
    />
  );
}
