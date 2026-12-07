import { redirect } from "next/navigation";
import { adminCatalogPath, adminEditionEditPath } from "@/domain/festival-routes";
import { resolveSharedImport } from "@/domain/shared-import";
import { requirePageUser } from "@/server/auth/dal";
import { getEditionBySlug, listUserEditions } from "@/server/services/festivals";
import { resolveActiveFestival } from "@/server/services/mappers";

export const dynamic = "force-dynamic";

interface LegacyImportPageProps {
  searchParams: Promise<{
    festival?: string;
    title?: string;
    text?: string;
    url?: string;
  }>;
}

export default async function LegacyImportRedirectPage({ searchParams }: LegacyImportPageProps) {
  const user = await requirePageUser("/import");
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

  const editPath = adminEditionEditPath({ brandSlug: target.festival.slug, year: target.year });
  const shared = resolveSharedImport(params);
  if (!shared) {
    redirect(editPath);
  }

  const query = new URLSearchParams();
  if (shared.url) {
    query.set("sharedUrl", shared.url);
  }
  if (shared.text) {
    query.set("sharedText", shared.text);
  }
  const qs = query.toString();
  redirect(qs ? `${editPath}?${qs}` : editPath);
}
