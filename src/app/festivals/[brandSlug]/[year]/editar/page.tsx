import { notFound, redirect } from "next/navigation";
import { adminEditionEditPath, festivalHomePath } from "@/domain/festival-routes";
import { requirePageUser } from "@/server/auth/dal";

export const dynamic = "force-dynamic";

interface LegacyFestivalEditPageProps {
  params: Promise<{ brandSlug: string; year: string }>;
}

export default async function LegacyFestivalEditRedirectPage({
  params,
}: LegacyFestivalEditPageProps) {
  const { brandSlug, year: yearParam } = await params;
  const year = Number(yearParam);
  if (!Number.isInteger(year) || year < 1950 || year > 2100) {
    notFound();
  }

  const user = await requirePageUser(
    `/festivals/${encodeURIComponent(brandSlug)}/${yearParam}/editar`,
  );
  if (user.role !== "ADMIN") {
    redirect(festivalHomePath({ brandSlug, year }));
  }

  redirect(adminEditionEditPath({ brandSlug, year }));
}
