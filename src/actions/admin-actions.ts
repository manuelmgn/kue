"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/actions/result";
import type {
  AdminArtistListDTO,
  AdminArtistRowDTO,
  AdminFeedbackItemDTO,
  AdminFeedbackListDTO,
} from "@/components/features/types";
import {
  type AdminAddArtistAliasInput,
  type AdminCreateArtistInput,
  type AdminCreateUserInput,
  type AdminDeleteArtistInput,
  type AdminDeleteFeedbackInput,
  type AdminDeleteUserInput,
  type AdminListArtistsInput,
  type AdminListFeedbackInput,
  type AdminMergeArtistsInput,
  type AdminRemoveArtistAliasInput,
  type AdminResetPasswordInput,
  type AdminResyncArtistInput,
  type AdminUpdateArtistInput,
  type AdminUpdateFeedbackInput,
  type AdminUpdateUserActiveInput,
  type AdminUpdateUserRoleInput,
  type CreateInvitationInput,
  type FestivalSocialLink,
  parseFestivalSocialLinks,
  type RevokeInvitationInput,
  type UpdateFestivalBrandInput,
  type UpdateFestivalEditionInput,
} from "@/domain/schemas";
import { getPlacesApiLanguage } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { requireActionAdmin } from "@/server/auth/dal";
import { getLocalizedPlaceName } from "@/server/clients/places";
import {
  adminAddArtistAlias,
  adminCreateArtist,
  adminDeleteArtist,
  adminMergeArtists,
  adminRemoveArtistAlias,
  adminResyncArtist,
  adminUpdateArtist,
  getAdminArtistRow,
  listAdminArtists,
} from "@/server/services/artists";
import {
  deleteAdminFeedback,
  listAdminFeedback,
  updateAdminFeedback,
} from "@/server/services/feedback";
import {
  deleteFestivalBrand,
  deleteFestivalEdition,
  updateFestivalBrand,
  updateFestivalEdition,
} from "@/server/services/festivals";
import {
  createInvitationLink,
  type InvitationLinkDTO,
  revokeInvitationLink,
} from "@/server/services/invitations";
import {
  adminCreateUser,
  adminDeleteUser,
  adminResetUserPassword,
  adminSetUserActive,
  adminSetUserRole,
  type PublicUserDTO,
} from "@/server/services/users";

export async function adminCreateInvitationAction(
  input: CreateInvitationInput,
): Promise<ActionResult<InvitationLinkDTO>> {
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const invitation = await createInvitationLink(admin.id, input);
    revalidatePath("/admin");
    return invitation;
  });
}

export async function adminRevokeInvitationAction(
  input: RevokeInvitationInput,
): Promise<ActionResult<InvitationLinkDTO>> {
  return runAction(async () => {
    await requireActionAdmin();
    const invitation = await revokeInvitationLink(input);
    revalidatePath("/admin");
    return invitation;
  });
}

export async function adminCreateUserAction(
  input: AdminCreateUserInput,
): Promise<ActionResult<PublicUserDTO>> {
  return runAction(async () => {
    await requireActionAdmin();
    const user = await adminCreateUser(input);
    revalidatePath("/admin");
    return user;
  });
}

export async function adminSetUserRoleAction(
  input: AdminUpdateUserRoleInput,
): Promise<ActionResult<PublicUserDTO>> {
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const user = await adminSetUserRole(admin.id, input);
    revalidatePath("/admin");
    return user;
  });
}

export async function adminSetUserActiveAction(
  input: AdminUpdateUserActiveInput,
): Promise<ActionResult<PublicUserDTO>> {
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const user = await adminSetUserActive(admin.id, input);
    revalidatePath("/admin");
    return user;
  });
}

export async function adminResetPasswordAction(
  input: AdminResetPasswordInput,
): Promise<ActionResult<{ reset: true }>> {
  return runAction(async () => {
    await requireActionAdmin();
    await adminResetUserPassword(input);
    revalidatePath("/admin");
    return { reset: true };
  });
}

export async function adminDeleteUserAction(
  input: AdminDeleteUserInput,
): Promise<ActionResult<{ deleted: true }>> {
  return runAction(async () => {
    const admin = await requireActionAdmin();
    await adminDeleteUser(admin.id, input);
    revalidatePath("/admin");
    return { deleted: true };
  });
}

export interface AdminUpdatedFestivalDTO {
  id: string;
  slug: string;
  name: string;
  location: string | null;
  locationProvince: string | null;
  locationRegion: string | null;
  locationCountry: string | null;
  locationCountryCode: string | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  locationPlaceId: string | null;
  logoPath: string | null;
  socialLinks: FestivalSocialLink[];
}

export interface AdminUpdatedEditionDTO {
  id: string;
  festivalId: string;
  brandSlug: string;
  slug: string;
  year: number;
  location: string | null;
  locationProvince: string | null;
  locationRegion: string | null;
  locationCountry: string | null;
  locationCountryCode: string | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  locationPlaceId: string | null;
  startDate: string | null;
  endDate: string | null;
  lineupSourceUrl: string | null;
}

function revalidateCatalogPaths() {
  revalidatePath("/", "layout");
  revalidatePath("/");
  revalidatePath("/admin", "layout");
  revalidatePath("/admin");
  revalidatePath("/festivals", "layout");
  revalidatePath("/festivals");
  revalidatePath("/search");
  revalidatePath("/lineup");
  revalidatePath("/manage");
  revalidatePath("/import");
  revalidatePath("/festival-mode");
}

export async function adminUpdateFestivalAction(
  input: UpdateFestivalBrandInput,
): Promise<ActionResult<AdminUpdatedFestivalDTO>> {
  const { locale, dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const updated = await updateFestivalBrand(input);
    const localizedLocation = await getLocalizedPlaceName(
      updated.locationPlaceId,
      getPlacesApiLanguage(locale),
      updated.location,
    );
    revalidateCatalogPaths();
    return {
      id: updated.id,
      slug: updated.slug,
      name: updated.name,
      location: localizedLocation,
      locationProvince: updated.locationProvince,
      locationRegion: updated.locationRegion,
      locationCountry: updated.locationCountry,
      locationCountryCode: updated.locationCountryCode,
      locationLatitude: updated.locationLatitude,
      locationLongitude: updated.locationLongitude,
      locationPlaceId: updated.locationPlaceId,
      logoPath: updated.logoPath,
      socialLinks: parseFestivalSocialLinks(updated.socialLinks),
    };
  }, dict.errors.updateFestival);
}

export async function adminUpdateEditionAction(
  input: UpdateFestivalEditionInput,
): Promise<ActionResult<AdminUpdatedEditionDTO>> {
  const { locale, dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const updated = await updateFestivalEdition(input, undefined, { actorUserId: admin.id });
    const localizedLocation = await getLocalizedPlaceName(
      updated.locationPlaceId,
      getPlacesApiLanguage(locale),
      updated.location,
    );
    revalidateCatalogPaths();
    revalidatePath("/notifications");
    return {
      id: updated.id,
      festivalId: updated.festivalId,
      brandSlug: updated.festival.slug,
      slug: updated.slug,
      year: updated.year,
      location: localizedLocation,
      locationProvince: updated.locationProvince,
      locationRegion: updated.locationRegion,
      locationCountry: updated.locationCountry,
      locationCountryCode: updated.locationCountryCode,
      locationLatitude: updated.locationLatitude,
      locationLongitude: updated.locationLongitude,
      locationPlaceId: updated.locationPlaceId,
      startDate: updated.startDate ? updated.startDate.toISOString().slice(0, 10) : null,
      endDate: updated.endDate ? updated.endDate.toISOString().slice(0, 10) : null,
      lineupSourceUrl: updated.lineupSourceUrl,
    };
  }, dict.errors.updateFestival);
}

export async function adminDeleteEditionAction(
  editionId: string,
): Promise<ActionResult<{ deleted: true }>> {
  return runAction(async () => {
    await requireActionAdmin();
    await deleteFestivalEdition(editionId);
    revalidateCatalogPaths();
    return { deleted: true };
  });
}

export async function adminDeleteFestivalAction(
  festivalId: string,
): Promise<ActionResult<{ deleted: true }>> {
  return runAction(async () => {
    await requireActionAdmin();
    await deleteFestivalBrand(festivalId);
    revalidateCatalogPaths();
    return { deleted: true };
  });
}

export async function adminListArtistsAction(
  input: AdminListArtistsInput = {},
): Promise<ActionResult<AdminArtistListDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    return listAdminArtists(input);
  }, dict.common.unexpectedError);
}

export async function adminGetArtistRowAction(
  artistId: string,
): Promise<ActionResult<AdminArtistRowDTO | null>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const cleanId = typeof artistId === "string" ? artistId.trim() : "";
    if (!cleanId || cleanId.length > 128) {
      return null;
    }
    return getAdminArtistRow(cleanId);
  }, dict.common.unexpectedError);
}

export async function adminCreateArtistAction(
  input: AdminCreateArtistInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminCreateArtist(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminUpdateArtistAction(
  input: AdminUpdateArtistInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminUpdateArtist(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminAddArtistAliasAction(
  input: AdminAddArtistAliasInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminAddArtistAlias(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminRemoveArtistAliasAction(
  input: AdminRemoveArtistAliasInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminRemoveArtistAlias(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminMergeArtistsAction(
  input: AdminMergeArtistsInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminMergeArtists(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminResyncArtistAction(
  input: AdminResyncArtistInput,
): Promise<ActionResult<AdminArtistRowDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const artist = await adminResyncArtist(input);
    revalidateCatalogPaths();
    return artist;
  }, dict.common.unexpectedError);
}

export async function adminDeleteArtistAction(
  input: AdminDeleteArtistInput,
): Promise<ActionResult<{ deleted: true }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    await adminDeleteArtist(input);
    revalidateCatalogPaths();
    return { deleted: true };
  }, dict.common.unexpectedError);
}

export async function adminListFeedbackAction(
  input: AdminListFeedbackInput = {},
): Promise<ActionResult<AdminFeedbackListDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    return listAdminFeedback(input);
  }, dict.common.unexpectedError);
}

export async function adminUpdateFeedbackAction(
  input: AdminUpdateFeedbackInput,
): Promise<ActionResult<AdminFeedbackItemDTO>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const updated = await updateAdminFeedback(admin.id, input);
    revalidatePath("/admin");
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return updated;
  }, dict.common.unexpectedError);
}

export async function adminDeleteFeedbackAction(
  input: AdminDeleteFeedbackInput,
): Promise<ActionResult<{ id: string; wasOpen: boolean }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const deleted = await deleteAdminFeedback(input);
    revalidatePath("/admin");
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return deleted;
  }, dict.common.unexpectedError);
}
