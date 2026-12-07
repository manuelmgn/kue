import { notFound } from "next/navigation";
import { FestivalGroupPlanningView } from "@/components/features/FestivalGroupPlanningView";
import { getServerDictionary } from "@/i18n/server";
import { requirePageUser } from "@/server/auth/dal";
import {
  getCachedEditionByBrandAndYear,
  getCachedUserEditionsWithCounts,
} from "@/server/services/cached-queries";
import {
  getFestivalComparison,
  getJointAgenda,
  getSavedFestivalComparison,
  listCoincidingFriendsForEdition,
  listJointAgendas,
  listSavedFestivalComparisons,
} from "@/server/services/group-planning";
import { toLocalizedFestivalSummary } from "@/server/services/mappers";

export const dynamic = "force-dynamic";

interface FestivalComparisonPageProps {
  params: Promise<{ brandSlug: string; year: string }>;
  searchParams: Promise<{ tab?: string; agenda?: string; comparison?: string }>;
}

export default async function FestivalComparisonPage({
  params,
  searchParams,
}: FestivalComparisonPageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);

  const [user, query, { locale }, edition] = await Promise.all([
    requirePageUser(`/festivals/${encodeURIComponent(brandSlug)}/${yearParam}/comparativa`),
    searchParams,
    getServerDictionary(),
    getCachedEditionByBrandAndYear(brandSlug, year),
  ]);

  if (!edition) {
    notFound();
  }

  const [festival, myEditions, coincidingFriends, savedComparisons, agendas] = await Promise.all([
    toLocalizedFestivalSummary(edition, locale),
    getCachedUserEditionsWithCounts(user.id),
    listCoincidingFriendsForEdition(user.id, edition.id).catch(() => []),
    listSavedFestivalComparisons(user.id, { editionId: edition.id }).catch(() => []),
    listJointAgendas(user.id, { editionId: edition.id }).catch(() => []),
  ]);
  const inMyFestivals = myEditions.some((ed) => ed.id === edition.id);

  const targetAgendaId =
    (query.agenda && agendas.some((a) => a.id === query.agenda) ? query.agenda : null) ??
    agendas[0]?.id ??
    null;
  const targetComparisonId =
    query.comparison && savedComparisons.some((c) => c.id === query.comparison)
      ? query.comparison
      : null;

  const [liveComparison, savedComparison, initialAgendaDetail] = await Promise.all([
    targetComparisonId
      ? Promise.resolve(null)
      : inMyFestivals && coincidingFriends.length > 0
        ? getFestivalComparison(user.id, { editionId: edition.id, sortBy: "AVG_DESC" }).catch(
            () => null,
          )
        : Promise.resolve(null),
    targetComparisonId
      ? getSavedFestivalComparison(user.id, targetComparisonId).catch(() => null)
      : Promise.resolve(null),
    targetAgendaId
      ? getJointAgenda(user.id, targetAgendaId).catch(() => null)
      : Promise.resolve(null),
  ]);

  return (
    <FestivalGroupPlanningView
      currentUserId={user.id}
      festival={festival}
      isInMyFestivals={inMyFestivals}
      coincidingFriends={coincidingFriends}
      initialComparison={savedComparison ?? liveComparison}
      initialComparisonId={targetComparisonId}
      initialSavedComparisons={savedComparisons}
      initialAgendas={agendas}
      initialAgendaDetail={initialAgendaDetail}
      initialTab={query.tab === "agenda" ? "agenda" : "comparison"}
    />
  );
}
