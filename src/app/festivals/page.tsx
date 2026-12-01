import { FestivalsView } from "@/components/features/FestivalsView";
import type { CatalogFestivalDTO, FestivalArchiveItemDTO } from "@/components/features/types";
import { parseFestivalSocialLinks } from "@/domain/schemas";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requirePageUser } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import { getCachedUserEditionsWithCounts } from "@/server/services/cached-queries";
import { listAllCatalogFestivals } from "@/server/services/festivals";

export const dynamic = "force-dynamic";

export default async function FestivalsPage() {
  const [user, { locale }] = await Promise.all([
    requirePageUser("/festivals"),
    getServerDictionary(),
  ]);
  const [rawMyEditions, rawCatalog] = await Promise.all([
    getCachedUserEditionsWithCounts(user.id),
    listAllCatalogFestivals(user.id),
  ]);

  const placesLang = getPlacesApiLanguage(locale);
  const uniquePlaceIds = new Set<string>();
  for (const ed of rawMyEditions) {
    if (ed.locationPlaceId) uniquePlaceIds.add(ed.locationPlaceId);
  }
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

  const archiveItems: FestivalArchiveItemDTO[] = rawMyEditions.map((ed) => ({
    id: ed.id,
    festivalId: ed.festival.id,
    brandSlug: ed.festival.slug,
    slug: ed.slug,
    name: ed.festival.name,
    year: ed.year,
    location: resolvePlace(ed.locationPlaceId, ed.location),
    startDate: ed.startDate ? ed.startDate.toISOString().slice(0, 10) : null,
    endDate: ed.endDate ? ed.endDate.toISOString().slice(0, 10) : null,
    entriesCount: ed._count.entries,
    logoPath: ed.festival.logoPath,
    socialLinks: parseFestivalSocialLinks(ed.festival.socialLinks),
  }));

  const catalogItems: CatalogFestivalDTO[] = rawCatalog.map((fest) => ({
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
    <FestivalsView
      initialFestivals={archiveItems}
      initialCatalog={catalogItems}
      activeFestivalSlug={null}
      todayIso={todayIso}
      isAdmin={user.role === "ADMIN"}
    />
  );
}
