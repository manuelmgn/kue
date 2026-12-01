import { notFound } from "next/navigation";
import { FestivalModeView } from "@/components/features/FestivalModeView";
import { getServerDictionary } from "@/i18n/server";
import { requirePageUser } from "@/server/auth/dal";
import { getCachedEditionByBrandAndYear } from "@/server/services/cached-queries";
import { listFestivalEntries } from "@/server/services/entries";
import { toLineupEntryDTO, toLocalizedFestivalSummary } from "@/server/services/mappers";

export const dynamic = "force-dynamic";

interface FestivalAgendaPageProps {
  params: Promise<{ brandSlug: string; year: string }>;
}

export default async function FestivalAgendaPage({ params }: FestivalAgendaPageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);

  const [user, { locale }, edition] = await Promise.all([
    requirePageUser(`/festivals/${encodeURIComponent(brandSlug)}/${yearParam}/agenda`),
    getServerDictionary(),
    getCachedEditionByBrandAndYear(brandSlug, year),
  ]);

  if (!edition) {
    notFound();
  }

  const [festival, rawEntries] = await Promise.all([
    toLocalizedFestivalSummary(edition, locale),
    listFestivalEntries(user.id, edition.id),
  ]);

  return (
    <FestivalModeView
      userId={user.id}
      festival={festival}
      entries={rawEntries.map(toLineupEntryDTO)}
      isAdmin={user.role === "ADMIN"}
    />
  );
}
