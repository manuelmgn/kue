import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LineupWorkspace } from "@/components/features/LineupWorkspace";
import { isEditionPast } from "@/domain/festival-dates";
import { ratingFilterSchema, statusFilterSchema, viewModeSchema } from "@/domain/schemas";
import { getServerDictionary } from "@/i18n/server";
import { requirePageUser } from "@/server/auth/dal";
import {
  getCachedEditionByBrandAndYear,
  getCachedUserEditionsWithCounts,
} from "@/server/services/cached-queries";
import { listFestivalEntries } from "@/server/services/entries";
import { toLineupEntryDTO, toLocalizedFestivalSummary } from "@/server/services/mappers";

export const dynamic = "force-dynamic";

interface FestivalCartelPageProps {
  params: Promise<{ brandSlug: string; year: string }>;
  searchParams: Promise<{
    q?: string;
    status?: string;
    rating?: string;
    view?: string;
    entry?: string;
  }>;
}

export default async function FestivalCartelPage({
  params,
  searchParams,
}: FestivalCartelPageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);

  const [user, queryParams, { locale }, edition] = await Promise.all([
    requirePageUser(`/festivals/${encodeURIComponent(brandSlug)}/${yearParam}/cartel`),
    searchParams,
    getServerDictionary(),
    getCachedEditionByBrandAndYear(brandSlug, year),
  ]);

  if (!edition) {
    notFound();
  }

  const [festival, myEditions, rawEntries] = await Promise.all([
    toLocalizedFestivalSummary(edition, locale),
    getCachedUserEditionsWithCounts(user.id),
    listFestivalEntries(user.id, edition.id),
  ]);
  const isInMyFestivals = myEditions.some((ed) => ed.id === edition.id);
  const isPastFestival = isEditionPast(edition);

  const initialQuery = queryParams.q ?? "";
  const initialEntryId = queryParams.entry?.trim() || null;
  const parsedStatus = statusFilterSchema.safeParse(queryParams.status);
  const initialStatus = parsedStatus.success ? parsedStatus.data : "ALL";
  const parsedRating = ratingFilterSchema.safeParse(queryParams.rating);
  const initialRating = parsedRating.success ? parsedRating.data : "ALL";
  const parsedView = viewModeSchema.safeParse(queryParams.view);
  const initialView = parsedView.success
    ? parsedView.data
    : isPastFestival && isInMyFestivals
      ? "index"
      : "grid";

  return (
    <Suspense fallback={null}>
      <LineupWorkspace
        festival={festival}
        isInMyFestivals={isInMyFestivals}
        isAdmin={user.role === "ADMIN"}
        isPastFestival={isPastFestival}
        initialEntries={rawEntries.map(toLineupEntryDTO)}
        initialQuery={initialQuery}
        initialStatus={initialStatus}
        initialRating={initialRating}
        initialView={initialView}
        initialEntryId={initialEntryId}
      />
    </Suspense>
  );
}
