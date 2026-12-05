import { notFound } from "next/navigation";
import { FestivalHomeView } from "@/components/features/FestivalHomeView";
import type { FestivalArchiveItemDTO, HomeArtistItemDTO } from "@/components/features/types";
import { computeDaysUntil, isPastDate } from "@/domain/festival-dates";
import { parseFestivalSocialLinks } from "@/domain/schemas";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requirePageUser } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import {
  getCachedEditionByBrandAndYear,
  getCachedUserEditionsWithCounts,
} from "@/server/services/cached-queries";
import { listEditionHomeArtists } from "@/server/services/festivals";

export const dynamic = "force-dynamic";

interface FestivalHomePageProps {
  params: Promise<{ brandSlug: string; year: string }>;
}

export default async function FestivalHomePage({ params }: FestivalHomePageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);
  const [user, { locale }, edition] = await Promise.all([
    requirePageUser(`/festivals/${encodeURIComponent(brandSlug)}/${yearParam}`),
    getServerDictionary(),
    getCachedEditionByBrandAndYear(brandSlug, year),
  ]);

  if (!edition) {
    notFound();
  }

  const [localizedLocation, myEditions, editionArtists] = await Promise.all([
    getLocalizedPlaceName(edition.locationPlaceId, getPlacesApiLanguage(locale), edition.location),
    getCachedUserEditionsWithCounts(user.id),
    listEditionHomeArtists(user.id, edition.id, undefined, { includeEdition: false }),
  ]);
  const inMyFestivals = myEditions.some((ed) => ed.id === edition.id);

  const todayIso = new Date().toISOString().slice(0, 10);
  const startDate = edition.startDate ? edition.startDate.toISOString().slice(0, 10) : null;
  const endDate = edition.endDate ? edition.endDate.toISOString().slice(0, 10) : null;

  const festivalDTO: FestivalArchiveItemDTO = {
    id: edition.id,
    festivalId: edition.festival.id,
    brandSlug: edition.festival.slug,
    slug: edition.slug,
    name: edition.festival.name,
    year: edition.year,
    location: localizedLocation,
    startDate,
    endDate,
    entriesCount: edition._count.entries,
    lineupSourceUrl: edition.lineupSourceUrl,
    logoPath: edition.festival.logoPath,
    socialLinks: parseFestivalSocialLinks(edition.festival.socialLinks),
  };

  const mapArtist = (
    artist: Awaited<ReturnType<typeof listEditionHomeArtists>>["queue"][number],
  ): HomeArtistItemDTO => ({
    id: artist.id,
    name: artist.name,
    imagePath: artist.imagePath,
    rating: artist.rating,
    status: artist.status,
    notes: artist.notes,
    festivalSlug: edition.slug,
    festivalBrandSlug: edition.festival.slug,
    festivalName: edition.festival.name,
    festivalYear: edition.year,
  });

  return (
    <FestivalHomeView
      festival={festivalDTO}
      isInMyFestivals={inMyFestivals}
      isUpcoming={!isPastDate(startDate, endDate, edition.year, todayIso)}
      daysUntil={computeDaysUntil(startDate, todayIso)}
      upNextArtists={editionArtists.queue.map(mapArtist)}
      upNextTotal={editionArtists.queueTotal}
      recentlyRatedArtists={editionArtists.recentlyRated.map(mapArtist)}
    />
  );
}
