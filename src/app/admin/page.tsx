import { AdminDashboardView } from "@/components/features/AdminDashboardView";
import type { CatalogFestivalDTO } from "@/components/features/types";
import { parseFestivalSocialLinks } from "@/domain/schemas";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requirePageAdmin } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import { listAdminArtists } from "@/server/services/artists";
import { listAdminFeedback } from "@/server/services/feedback";
import { listAllCatalogFestivals } from "@/server/services/festivals";
import { listInvitationLinks } from "@/server/services/invitations";
import { getAdminDashboardData } from "@/server/services/users";
import { countLegacyBlobArtwork } from "@/server/sync/migrate-blob-artwork";

export const dynamic = "force-dynamic";

interface AdminPageProps {
  searchParams: Promise<{ tab?: string; editFestival?: string; feedback?: string }>;
}

export default async function AdminPage({ searchParams }: AdminPageProps) {
  const admin = await requirePageAdmin();
  const [
    params,
    { locale },
    dashboard,
    invitations,
    rawCatalog,
    initialArtists,
    initialFeedback,
    initialLegacyBlobCounts,
  ] = await Promise.all([
    searchParams,
    getServerDictionary(),
    getAdminDashboardData(),
    listInvitationLinks(),
    listAllCatalogFestivals(admin.id),
    listAdminArtists({ page: 1, pageSize: 50 }),
    listAdminFeedback({ page: 1, pageSize: 25 }),
    countLegacyBlobArtwork(),
  ]);

  const initialEditFestivalId = params.editFestival?.trim() || undefined;
  const initialHighlightFeedbackId = params.feedback?.trim() || undefined;
  const initialTab: "users" | "invitations" | "catalog" | "artists" | "feedback" =
    initialEditFestivalId || params.tab === "catalog"
      ? "catalog"
      : params.tab === "feedback" || initialHighlightFeedbackId
        ? "feedback"
        : params.tab === "artists"
          ? "artists"
          : params.tab === "invitations"
            ? "invitations"
            : "users";

  const placesLang = getPlacesApiLanguage(locale);
  const uniquePlaceIds = new Set<string>();
  for (const fest of rawCatalog) {
    if (fest.locationPlaceId) uniquePlaceIds.add(fest.locationPlaceId);
    for (const ed of fest.editions) {
      if (ed.locationPlaceId) uniquePlaceIds.add(ed.locationPlaceId);
    }
  }

  const placeNameMap = new Map<string, string | null>();
  await Promise.all(
    Array.from(uniquePlaceIds).map(async (placeId) => {
      const resolved = await getLocalizedPlaceName(placeId, placesLang, null);
      placeNameMap.set(placeId, resolved);
    }),
  );

  const resolvePlace = (placeId: string | null | undefined, fallback: string | null) =>
    (placeId ? placeNameMap.get(placeId) : null) ?? fallback;

  const catalog: CatalogFestivalDTO[] = rawCatalog.map((fest) => ({
    id: fest.id,
    slug: fest.slug,
    name: fest.name,
    location: resolvePlace(fest.locationPlaceId, fest.location),
    locationProvince: fest.locationProvince,
    locationRegion: fest.locationRegion,
    locationCountry: fest.locationCountry,
    locationCountryCode: fest.locationCountryCode,
    locationLatitude: fest.locationLatitude,
    locationLongitude: fest.locationLongitude,
    locationPlaceId: fest.locationPlaceId,
    logoPath: fest.logoPath,
    socialLinks: parseFestivalSocialLinks(fest.socialLinks),
    editions: fest.editions.map((ed) => ({
      id: ed.id,
      festivalId: fest.id,
      slug: ed.slug,
      year: ed.year,
      location: resolvePlace(ed.locationPlaceId, ed.location),
      locationProvince: ed.locationProvince,
      locationRegion: ed.locationRegion,
      locationCountry: ed.locationCountry,
      locationCountryCode: ed.locationCountryCode,
      locationLatitude: ed.locationLatitude,
      locationLongitude: ed.locationLongitude,
      locationPlaceId: ed.locationPlaceId,
      startDate: ed.startDate ? ed.startDate.toISOString().slice(0, 10) : null,
      endDate: ed.endDate ? ed.endDate.toISOString().slice(0, 10) : null,
      lineupSourceUrl: ed.lineupSourceUrl,
      entriesCount: ed._count.entries,
      followersCount: ed._count.followers,
      isAdded: ed.isAdded,
    })),
  }));

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <AdminDashboardView
      key={`${initialTab}-${initialEditFestivalId ?? ""}-${initialHighlightFeedbackId ?? ""}`}
      currentUserId={admin.id}
      todayIso={todayIso}
      initialStats={dashboard.stats}
      initialUsers={dashboard.users}
      initialInvitations={invitations}
      initialCatalog={catalog}
      initialArtists={initialArtists}
      initialFeedback={initialFeedback}
      initialLegacyBlobCounts={initialLegacyBlobCounts}
      initialTab={initialTab}
      initialEditFestivalId={initialEditFestivalId}
      initialHighlightFeedbackId={initialHighlightFeedbackId}
    />
  );
}
