import { redirect } from "next/navigation";
import { adminCatalogPath, adminEditionEditPath } from "@/domain/festival-routes";
import { requirePageUser } from "@/server/auth/dal";
import { getEditionBySlug, listUserEditions } from "@/server/services/festivals";
import { resolveActiveFestival } from "@/server/services/mappers";

export const dynamic = "force-dynamic";

interface LegacyManagePageProps {
  searchParams: Promise<{ festival?: string }>;
}

export default async function LegacyManageRedirectPage({ searchParams }: LegacyManagePageProps) {
  const user = await requirePageUser("/manage");
  if (user.role !== "ADMIN") {
    redirect("/festivals");
  }
  const [params, editions] = await Promise.all([searchParams, listUserEditions(user.id)]);

  const requested = params.festival
    ? (editions.find((ed) => ed.slug === params.festival) ??
      (await getEditionBySlug(params.festival)))
    : null;
  const target = requested ?? resolveActiveFestival(editions, params.festival);

  if (!target) {
    redirect(adminCatalogPath());
  }

  redirect(adminEditionEditPath({ brandSlug: target.festival.slug, year: target.year }));
}
