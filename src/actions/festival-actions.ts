"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/actions/result";
import type {
  CatalogFestivalDTO,
  FestivalArchiveItemDTO,
  FestivalSummary,
} from "@/components/features/types";
import {
  type ApplyLineupDiffInput,
  type CreateFestivalBrandInput,
  type CreateFestivalEditionInput,
  parseFestivalSocialLinks,
  type UpdateFestivalInput,
  type UpdateFestivalSyncConfigInput,
} from "@/domain/schemas";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requireActionAdmin, requireActionUser } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import {
  addEditionToUserFestivals,
  createFestivalBrand,
  createFestivalEdition,
  removeEditionFromUserFestivals,
  updateFestival,
} from "@/server/services/festivals";
import {
  type ApplyLineupDiffResult,
  applyPendingLineupDiff,
  type CheckFestivalLineupResult,
  checkFestivalLineupSync,
  dismissPendingLineupDiff,
  updateFestivalSyncConfig,
} from "@/server/services/lineup-sync";
import { toFestivalSummary, toLocalizedFestivalSummary } from "@/server/services/mappers";

export interface CreateFestivalActionResult extends FestivalSummary {
  initialEntriesCount: number;
  initialNewArtistsCount: number;
  initialSyncError: string | null;
}

function revalidateFestivalViews() {
  revalidatePath("/", "layout");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/lineup");
  revalidatePath("/festivals");
  revalidatePath("/manage");
  revalidatePath("/import");
  revalidatePath("/festival-mode");
}

export async function createFestivalAction(
  input: CreateFestivalBrandInput,
): Promise<ActionResult<CatalogFestivalDTO>> {
  const { locale, dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const created = await createFestivalBrand(input, admin.id);
    const localizedLocation = await getLocalizedPlaceName(
      created.locationPlaceId,
      getPlacesApiLanguage(locale),
      created.location,
    );

    revalidateFestivalViews();
    return {
      id: created.id,
      slug: created.slug,
      name: created.name,
      location: localizedLocation,
      locationProvince: created.locationProvince,
      locationRegion: created.locationRegion,
      locationCountry: created.locationCountry,
      locationCountryCode: created.locationCountryCode,
      locationLatitude: created.locationLatitude,
      locationLongitude: created.locationLongitude,
      locationPlaceId: created.locationPlaceId,
      logoPath: created.logoPath,
      socialLinks: parseFestivalSocialLinks(created.socialLinks),
      editions: [],
    };
  }, dict.errors.createFestival);
}

export async function createFestivalEditionAction(
  input: CreateFestivalEditionInput,
): Promise<ActionResult<CreateFestivalActionResult>> {
  const { locale, dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const created = await createFestivalEdition(input, admin.id);

    let initialEntriesCount = 0;
    let initialNewArtistsCount = 0;
    let initialSyncError: string | null = null;

    if (created.lineupSourceUrl) {
      try {
        const syncResult = await checkFestivalLineupSync(created.id, {
          force: true,
          applyDirectly: true,
          actorUserId: admin.id,
        });
        initialEntriesCount = syncResult.addedCount;
        initialNewArtistsCount = syncResult.newArtistsCount;
      } catch (error: unknown) {
        initialSyncError = error instanceof Error ? error.message : dict.errors.importLineup;
      }
    }

    const localizedSummary = await toLocalizedFestivalSummary(created, locale);
    revalidateFestivalViews();
    return {
      ...localizedSummary,
      initialEntriesCount,
      initialNewArtistsCount,
      initialSyncError,
    };
  }, dict.errors.createFestival);
}

export async function addEditionToMyFestivalsAction(
  editionId: string,
): Promise<ActionResult<FestivalArchiveItemDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const edition = await addEditionToUserFestivals(user.id, editionId);
    revalidateFestivalViews();
    return {
      ...toFestivalSummary(edition),
      startDate: edition.startDate ? edition.startDate.toISOString().slice(0, 10) : null,
      endDate: edition.endDate ? edition.endDate.toISOString().slice(0, 10) : null,
      entriesCount: edition._count.entries,
      logoPath: edition.festival.logoPath,
      socialLinks: parseFestivalSocialLinks(edition.festival.socialLinks),
    };
  }, dict.errors.updateFestival);
}

export async function removeEditionFromMyFestivalsAction(
  editionId: string,
): Promise<ActionResult<{ removed: true }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    await removeEditionFromUserFestivals(user.id, editionId);
    revalidateFestivalViews();
    return { removed: true };
  }, dict.errors.updateFestival);
}

export async function updateFestivalAction(
  input: UpdateFestivalInput,
): Promise<ActionResult<FestivalSummary>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const updated = await updateFestival(input, undefined, { actorUserId: admin.id });
    revalidateFestivalViews();
    revalidatePath("/notifications");
    return toFestivalSummary(updated);
  }, dict.errors.updateFestival);
}

export async function updateFestivalSyncConfigAction(
  input: UpdateFestivalSyncConfigInput,
): Promise<ActionResult<{ festivalId: string }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const updated = await updateFestivalSyncConfig(input);
    revalidatePath("/admin", "layout");
    revalidatePath("/manage");
    revalidatePath("/festivals", "layout");
    return { festivalId: updated.id };
  }, dict.errors.updateFestival);
}

export async function checkFestivalLineupAction(
  festivalId: string,
  force = false,
): Promise<ActionResult<CheckFestivalLineupResult>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const result = await checkFestivalLineupSync(festivalId, { force, actorUserId: admin.id });
    revalidateFestivalViews();
    revalidatePath("/notifications");
    return result;
  }, dict.errors.importLineup);
}

export async function applyPendingLineupDiffAction(
  input: ApplyLineupDiffInput,
): Promise<ActionResult<ApplyLineupDiffResult>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const result = await applyPendingLineupDiff(input, { actorUserId: admin.id });
    revalidateFestivalViews();
    revalidatePath("/notifications");
    return result;
  }, dict.errors.importLineup);
}

export async function dismissPendingLineupDiffAction(
  festivalId: string,
): Promise<ActionResult<{ dismissed: true }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    await dismissPendingLineupDiff(festivalId);
    revalidatePath("/admin", "layout");
    revalidatePath("/manage");
    revalidatePath("/festivals", "layout");
    return { dismissed: true };
  }, dict.errors.updateFestival);
}
