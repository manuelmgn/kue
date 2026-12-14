"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import {
  adminCreateInvitationAction,
  adminCreateUserAction,
  adminDeleteEditionAction,
  adminDeleteFestivalAction,
  adminDeleteUserAction,
  adminResetPasswordAction,
  adminRevokeInvitationAction,
  adminSetUserActiveAction,
  adminSetUserRoleAction,
  adminUpdateFestivalAction,
} from "@/actions/admin-actions";
import { createFestivalAction, createFestivalEditionAction } from "@/actions/festival-actions";
import { AdminArtistsPanel } from "@/components/features/AdminArtistsPanel";
import { AdminBlobMigrationBanner } from "@/components/features/AdminBlobMigrationBanner";
import { AdminFeedbackPanel } from "@/components/features/AdminFeedbackPanel";
import { FestivalLogoField, syncFestivalLogoUpload } from "@/components/features/FestivalLogoField";
import {
  type EditableSocialLinkRow,
  FestivalSocialLinksField,
  getSocialTypeLabel,
  toEditableSocialLinkRows,
  validateEditableSocialLinkRows,
} from "@/components/features/FestivalSocialLinksField";
import { PlaceAutocomplete } from "@/components/features/PlaceAutocomplete";
import type {
  AdminArtistListDTO,
  AdminDashboardStatsDTO,
  AdminFeedbackListDTO,
  AdminUserRowDTO,
  CatalogFestivalDTO,
  InvitationLinkDTO,
  InvitationStatus,
  LegacyBlobArtworkCounts,
} from "@/components/features/types";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { FestivalLogo } from "@/components/ui/FestivalLogo";
import { HairlineButton } from "@/components/ui/HairlineButton";
import { PageHeading } from "@/components/ui/MobileScrollHeader";
import { ShareButton } from "@/components/ui/ShareButton";
import { formatDateRange, formatDateTime } from "@/domain/date-format";
import { adminEditionEditPath } from "@/domain/festival-routes";
import { buildPlaceCandidateFromLocation } from "@/domain/places";
import {
  INVITATION_DEFAULT_DURATION,
  INVITATION_DEFAULT_MAX_USES,
  INVITATION_DURATIONS,
  INVITATION_MAX_USES,
  INVITATION_MIN_USES,
  type InvitationDuration,
  type PlaceCandidate,
  type UserRole,
} from "@/domain/schemas";
import { useI18n } from "@/i18n/context";

interface AdminDashboardViewProps {
  currentUserId: string;
  todayIso?: string | undefined;
  initialStats: AdminDashboardStatsDTO;
  initialUsers: AdminUserRowDTO[];
  initialInvitations: InvitationLinkDTO[];
  initialCatalog: CatalogFestivalDTO[];
  initialArtists?: AdminArtistListDTO | undefined;
  initialFeedback?: AdminFeedbackListDTO | undefined;
  initialLegacyBlobCounts?: LegacyBlobArtworkCounts | undefined;
  initialTab?: "users" | "invitations" | "catalog" | "artists" | "feedback" | undefined;
  initialEditFestivalId?: string | undefined;
  initialHighlightFeedbackId?: string | undefined;
}

const EMPTY_ADMIN_ARTISTS: AdminArtistListDTO = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
};

const EMPTY_ADMIN_FEEDBACK: AdminFeedbackListDTO = {
  items: [],
  total: 0,
  openCount: 0,
  page: 1,
  pageSize: 25,
};

const INVITATION_USES_OPTIONS = Array.from(
  { length: INVITATION_MAX_USES - INVITATION_MIN_USES + 1 },
  (_, index) => INVITATION_MIN_USES + index,
);

function buildFestivalPlaceCandidate(festival: CatalogFestivalDTO): PlaceCandidate | null {
  return buildPlaceCandidateFromLocation(festival, "saved-fest");
}

export function AdminDashboardView({
  currentUserId,
  todayIso,
  initialStats,
  initialUsers,
  initialInvitations,
  initialCatalog,
  initialArtists,
  initialFeedback,
  initialLegacyBlobCounts,
  initialTab = "users",
  initialEditFestivalId,
  initialHighlightFeedbackId,
}: AdminDashboardViewProps) {
  const { dict } = useI18n();
  const router = useRouter();
  const formId = useId();

  const initialEditFestival = initialEditFestivalId
    ? (initialCatalog.find((f) => f.id === initialEditFestivalId) ?? null)
    : null;

  const [activeTab, setActiveTab] = useState<
    "users" | "invitations" | "catalog" | "artists" | "feedback"
  >(initialEditFestival ? "catalog" : initialTab);
  const [stats, setStats] = useState(initialStats);
  const [users, setUsers] = useState(initialUsers);
  const [invitations, setInvitations] = useState(initialInvitations);
  const [catalog, setCatalog] = useState(initialCatalog);
  const [userQuery, setUserQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Create user form
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("USER");

  // Create invitation form
  const [inviteMaxUses, setInviteMaxUses] = useState<number>(INVITATION_DEFAULT_MAX_USES);
  const [inviteDuration, setInviteDuration] = useState<InvitationDuration>(
    INVITATION_DEFAULT_DURATION,
  );
  const [latestCreatedInvite, setLatestCreatedInvite] = useState<InvitationLinkDTO | null>(null);

  // Reset password inline row
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordDraft, setResetPasswordDraft] = useState("");

  // Catalog search + create/edit general festival & create annual edition
  const [catalogQuery, setCatalogQuery] = useState("");
  const [showCreateFestival, setShowCreateFestival] = useState(false);
  const [newFestName, setNewFestName] = useState("");
  const [newFestLocationQuery, setNewFestLocationQuery] = useState("");
  const [newFestSelectedPlace, setNewFestSelectedPlace] = useState<PlaceCandidate | null>(null);
  const [newFestLocationInvalid, setNewFestLocationInvalid] = useState(false);
  const [newFestSocialRows, setNewFestSocialRows] = useState<EditableSocialLinkRow[]>([]);
  const [newFestPendingLogoFile, setNewFestPendingLogoFile] = useState<File | null>(null);

  const [creatingEditionForId, setCreatingEditionForId] = useState<string | null>(null);
  const [newEdYear, setNewEdYear] = useState(
    () => todayIso?.slice(0, 4) ?? String(new Date().getUTCFullYear()),
  );
  const [newEdStartDate, setNewEdStartDate] = useState("");
  const [newEdEndDate, setNewEdEndDate] = useState("");
  const [newEdLineupUrl, setNewEdLineupUrl] = useState("");
  const [newEdSyncSchedule, setNewEdSyncSchedule] = useState<"once" | "12" | "24" | "168">("24");

  const [editingFestivalId, setEditingFestivalId] = useState<string | null>(
    initialEditFestival?.id ?? null,
  );
  const [festNameDraft, setFestNameDraft] = useState(initialEditFestival?.name ?? "");
  const [festLocationQuery, setFestLocationQuery] = useState(initialEditFestival?.location ?? "");
  const [festSelectedPlace, setFestSelectedPlace] = useState<PlaceCandidate | null>(() =>
    initialEditFestival ? buildFestivalPlaceCandidate(initialEditFestival) : null,
  );
  const [festLocationInvalid, setFestLocationInvalid] = useState(false);
  const [festSocialRows, setFestSocialRows] = useState<EditableSocialLinkRow[]>(() =>
    initialEditFestival ? toEditableSocialLinkRows(initialEditFestival.socialLinks) : [],
  );
  const [festPendingLogoFile, setFestPendingLogoFile] = useState<File | null>(null);
  const [festRemoveLogo, setFestRemoveLogo] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    setCatalog(initialCatalog);
  }, [initialCatalog]);

  const formatDate = (iso: string | null) => {
    if (!iso) return dict.admin.neverLoggedIn;
    return formatDateTime(iso);
  };

  const buildInviteUrl = (token: string) => {
    const path = `/register?invite=${encodeURIComponent(token)}`;
    return origin ? `${origin}${path}` : path;
  };

  const getDurationLabel = (duration: InvitationDuration) => {
    switch (duration) {
      case "5h":
        return dict.admin.invitationDuration5h;
      case "24h":
        return dict.admin.invitationDuration24h;
      case "72h":
        return dict.admin.invitationDuration72h;
      case "7d":
        return dict.admin.invitationDuration7d;
      case "30d":
        return dict.admin.invitationDuration30d;
    }
  };

  const getInvitationStatusLabel = (status: InvitationStatus) => {
    switch (status) {
      case "ACTIVE":
        return dict.admin.invitationStatusActive;
      case "EXHAUSTED":
        return dict.admin.invitationStatusExhausted;
      case "EXPIRED":
        return dict.admin.invitationStatusExpired;
      case "REVOKED":
        return dict.admin.invitationStatusRevoked;
    }
  };

  const handleCreateInvitation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyKey("create-invite");
    try {
      const res = await adminCreateInvitationAction({
        maxUses: inviteMaxUses,
        duration: inviteDuration,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setInvitations((prev) => [res.data, ...prev]);
      setLatestCreatedInvite(res.data);
      setStats((prev) => ({
        ...prev,
        activeInvitations: prev.activeInvitations + 1,
      }));
      setNotice(dict.admin.invitationCreated);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeInvitation = async (invite: InvitationLinkDTO) => {
    setError(null);
    setNotice(null);
    setBusyKey(`revoke-invite-${invite.id}`);
    try {
      const res = await adminRevokeInvitationAction({ invitationId: invite.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setInvitations((prev) => prev.map((item) => (item.id === invite.id ? res.data : item)));
      if (latestCreatedInvite?.id === invite.id) {
        setLatestCreatedInvite(null);
      }
      if (invite.status === "ACTIVE") {
        setStats((prev) => ({
          ...prev,
          activeInvitations: Math.max(0, prev.activeInvitations - 1),
        }));
      }
      setNotice(dict.admin.invitationRevoked);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyKey("create-user");
    try {
      const res = await adminCreateUserAction({
        username: newUsername,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const created: AdminUserRowDTO = {
        ...res.data,
        editionsCount: 0,
        ratedArtistsCount: 0,
        activeSessionsCount: 0,
      };
      setUsers((prev) => [...prev, created]);
      setStats((prev) => ({
        ...prev,
        totalUsers: prev.totalUsers + 1,
        activeUsers: prev.activeUsers + 1,
        adminUsers: prev.adminUsers + (created.role === "ADMIN" ? 1 : 0),
      }));
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
      setNewRole("USER");
      setShowCreateUser(false);
      setNotice(dict.admin.userCreated);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: UserRole) => {
    setError(null);
    setNotice(null);
    setBusyKey(`role-${userId}`);
    try {
      const res = await adminSetUserRoleAction({ userId, role: nextRole });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: res.data.role } : u)));
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleActiveToggle = async (userId: string, nextActive: boolean) => {
    setError(null);
    setNotice(null);
    setBusyKey(`active-${userId}`);
    try {
      const res = await adminSetUserActiveAction({ userId, isActive: nextActive });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? {
                ...u,
                isActive: res.data.isActive,
                activeSessionsCount: res.data.isActive ? u.activeSessionsCount : 0,
              }
            : u,
        ),
      );
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetPassword = async (userId: string) => {
    setError(null);
    setNotice(null);
    setBusyKey(`reset-${userId}`);
    try {
      const res = await adminResetPasswordAction({ userId, newPassword: resetPasswordDraft });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setResetTargetId(null);
      setResetPasswordDraft("");
      setNotice(dict.admin.passwordResetSuccess);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const executeDeleteUser = async (user: AdminUserRowDTO) => {
    setError(null);
    setNotice(null);
    setBusyKey(`del-${user.id}`);
    try {
      const res = await adminDeleteUserAction({ userId: user.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      setStats((prev) => ({
        ...prev,
        totalUsers: Math.max(0, prev.totalUsers - 1),
        activeUsers: user.isActive ? Math.max(0, prev.activeUsers - 1) : prev.activeUsers,
      }));
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const openCreateFestival = () => {
    setError(null);
    setNotice(null);
    setEditingFestivalId(null);
    setCreatingEditionForId(null);
    if (showCreateFestival) {
      setShowCreateFestival(false);
      return;
    }
    setNewFestName(catalogQuery.trim());
    setNewFestLocationQuery("");
    setNewFestSelectedPlace(null);
    setNewFestLocationInvalid(false);
    setNewFestSocialRows([]);
    setNewFestPendingLogoFile(null);
    setShowCreateFestival(true);
  };

  const handleCreateFestival = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (newFestLocationQuery.trim().length > 0 && !newFestSelectedPlace) {
      setNewFestLocationInvalid(true);
      setError(dict.importer.locationInvalidError);
      return;
    }

    const validatedSocial = validateEditableSocialLinkRows(newFestSocialRows);
    if (!validatedSocial.ok) {
      setError(dict.catalog.socialUrlInvalidError);
      return;
    }

    const hasLocation = newFestLocationQuery.trim().length > 0 && newFestSelectedPlace !== null;
    setBusyKey("create-fest");
    try {
      const res = await createFestivalAction({
        name: newFestName,
        location: hasLocation ? newFestSelectedPlace.name : null,
        locationProvince: hasLocation ? newFestSelectedPlace.province : null,
        locationRegion: hasLocation ? newFestSelectedPlace.region : null,
        locationCountry: hasLocation ? newFestSelectedPlace.country : null,
        locationCountryCode: hasLocation ? newFestSelectedPlace.countryCode : null,
        locationLatitude: hasLocation ? newFestSelectedPlace.latitude : null,
        locationLongitude: hasLocation ? newFestSelectedPlace.longitude : null,
        locationPlaceId: hasLocation ? newFestSelectedPlace.placeId : null,
        socialLinks: validatedSocial.links,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      let createdBrand = res.data;
      let logoWarning: string | null = null;
      if (newFestPendingLogoFile) {
        const logoSync = await syncFestivalLogoUpload({
          festivalId: createdBrand.id,
          pendingFile: newFestPendingLogoFile,
          removeExisting: false,
          tooLargeMessage: dict.profile.avatarTooLargeError,
          fallbackErrorMessage: dict.errors.updateFestival,
        });
        if (logoSync.ok) {
          createdBrand = { ...createdBrand, logoPath: logoSync.logoPath };
        } else {
          logoWarning = dict.catalog.logoUploadWarning(logoSync.error);
        }
      }

      setCatalog((prev) => {
        const exists = prev.some((f) => f.id === createdBrand.id);
        const next = exists
          ? prev.map((f) => (f.id === createdBrand.id ? createdBrand : f))
          : [...prev, createdBrand];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      setStats((prev) => ({ ...prev, totalFestivals: prev.totalFestivals + 1 }));
      setShowCreateFestival(false);
      setNewFestName("");
      setNewFestLocationQuery("");
      setNewFestSelectedPlace(null);
      setNewFestSocialRows([]);
      setNewFestPendingLogoFile(null);
      setNotice(logoWarning ?? dict.catalog.festivalCreatedNotice(createdBrand.name));
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const openCreateEdition = (festival: CatalogFestivalDTO) => {
    setError(null);
    setNotice(null);
    setShowCreateFestival(false);
    setEditingFestivalId(null);
    if (creatingEditionForId === festival.id) {
      setCreatingEditionForId(null);
      return;
    }
    const highestYear = festival.editions[0]?.year;
    setNewEdYear(highestYear ? String(highestYear + 1) : String(new Date().getUTCFullYear()));
    setNewEdStartDate("");
    setNewEdEndDate("");
    setNewEdLineupUrl("");
    setNewEdSyncSchedule("24");
    setCreatingEditionForId(festival.id);
  };

  const handleNewEdStartDateChange = (nextStart: string) => {
    setNewEdStartDate(nextStart);
    const yearMatch = nextStart.match(/^(\d{4})-/);
    if (yearMatch?.[1]) {
      setNewEdYear(yearMatch[1]);
    }
    if (newEdEndDate && nextStart && newEdEndDate < nextStart) {
      setNewEdEndDate("");
    }
  };

  const handleCreateEdition = async (
    event: React.FormEvent<HTMLFormElement>,
    festival: CatalogFestivalDTO,
  ) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (newEdStartDate && newEdEndDate && newEdEndDate < newEdStartDate) {
      setError(dict.importer.dateOrderError);
      return;
    }

    const trimmedUrl = newEdLineupUrl.trim();
    const autoSyncEnabled = trimmedUrl.length > 0 && newEdSyncSchedule !== "once";
    const syncIntervalHours = newEdSyncSchedule === "once" ? 24 : Number(newEdSyncSchedule);

    setBusyKey(`create-ed-${festival.id}`);
    try {
      const res = await createFestivalEditionAction({
        festivalId: festival.id,
        year: Number(newEdYear),
        startDate: newEdStartDate ? new Date(`${newEdStartDate}T00:00:00.000Z`) : null,
        endDate: newEdEndDate ? new Date(`${newEdEndDate}T00:00:00.000Z`) : null,
        lineupSourceUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
        autoSyncEnabled,
        syncIntervalHours,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      const created = res.data;
      setCatalog((prev) =>
        prev.map((f) =>
          f.id === festival.id
            ? {
                ...f,
                editions: [
                  ...f.editions,
                  {
                    id: created.id,
                    festivalId: festival.id,
                    slug: created.slug,
                    year: created.year,
                    location: created.location,
                    startDate: newEdStartDate || null,
                    endDate: newEdEndDate || null,
                    lineupSourceUrl: trimmedUrl || null,
                    entriesCount: created.initialEntriesCount,
                    followersCount: 1,
                    isAdded: true,
                  },
                ].sort((a, b) => b.year - a.year),
              }
            : f,
        ),
      );
      setStats((prev) => ({ ...prev, totalEditions: prev.totalEditions + 1 }));
      setCreatingEditionForId(null);
      if (created.initialSyncError) {
        setNotice(dict.manage.autoSync.initialImportFailed(created.initialSyncError));
      } else if (created.initialEntriesCount > 0) {
        setNotice(
          dict.manage.autoSync.initialImportSuccess(
            created.initialEntriesCount,
            created.initialNewArtistsCount,
          ),
        );
      } else {
        setNotice(dict.admin.editionUpdated);
      }
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const openEditFestival = (festival: CatalogFestivalDTO) => {
    setError(null);
    setNotice(null);
    setShowCreateFestival(false);
    setCreatingEditionForId(null);
    if (editingFestivalId === festival.id) {
      setEditingFestivalId(null);
      return;
    }
    setEditingFestivalId(festival.id);
    setFestNameDraft(festival.name);
    setFestLocationQuery(festival.location ?? "");
    setFestLocationInvalid(false);
    setFestSelectedPlace(buildFestivalPlaceCandidate(festival));
    setFestSocialRows(toEditableSocialLinkRows(festival.socialLinks));
    setFestPendingLogoFile(null);
    setFestRemoveLogo(false);
  };

  const handleUpdateFestival = async (
    event: React.FormEvent<HTMLFormElement>,
    festival: CatalogFestivalDTO,
  ) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (festLocationQuery.trim().length > 0 && !festSelectedPlace) {
      setFestLocationInvalid(true);
      setError(dict.importer.locationInvalidError);
      return;
    }

    const validatedSocial = validateEditableSocialLinkRows(festSocialRows);
    if (!validatedSocial.ok) {
      setError(dict.catalog.socialUrlInvalidError);
      return;
    }

    const hasLocation = festLocationQuery.trim().length > 0 && festSelectedPlace !== null;
    const isSavedPlaceholder = festSelectedPlace?.placeId === `saved-fest-${festival.id}`;

    setBusyKey(`edit-fest-${festival.id}`);
    try {
      const res = await adminUpdateFestivalAction({
        festivalId: festival.id,
        name: festNameDraft,
        location: hasLocation ? festSelectedPlace.name : null,
        locationProvince: hasLocation ? festSelectedPlace.province : null,
        locationRegion: hasLocation ? festSelectedPlace.region : null,
        locationCountry: hasLocation ? festSelectedPlace.country : null,
        locationCountryCode: hasLocation ? festSelectedPlace.countryCode : null,
        locationLatitude: hasLocation ? festSelectedPlace.latitude : null,
        locationLongitude: hasLocation ? festSelectedPlace.longitude : null,
        locationPlaceId:
          hasLocation && !isSavedPlaceholder
            ? festSelectedPlace.placeId
            : hasLocation
              ? festival.locationPlaceId
              : null,
        socialLinks: validatedSocial.links,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      let finalLogoPath = res.data.logoPath;
      let logoWarning: string | null = null;
      if (festPendingLogoFile || festRemoveLogo) {
        const logoSync = await syncFestivalLogoUpload({
          festivalId: festival.id,
          pendingFile: festPendingLogoFile,
          removeExisting: festRemoveLogo,
          tooLargeMessage: dict.profile.avatarTooLargeError,
          fallbackErrorMessage: dict.errors.updateFestival,
        });
        if (logoSync.ok) {
          finalLogoPath = logoSync.logoPath;
        } else {
          logoWarning = dict.catalog.logoUploadWarning(logoSync.error);
        }
      }

      setCatalog((prev) =>
        prev
          .map((f) =>
            f.id === festival.id
              ? {
                  ...f,
                  name: res.data.name,
                  location: res.data.location,
                  locationProvince: res.data.locationProvince,
                  locationRegion: res.data.locationRegion,
                  locationCountry: res.data.locationCountry,
                  locationCountryCode: res.data.locationCountryCode,
                  locationLatitude: res.data.locationLatitude,
                  locationLongitude: res.data.locationLongitude,
                  locationPlaceId: res.data.locationPlaceId,
                  logoPath: finalLogoPath,
                  socialLinks: res.data.socialLinks,
                }
              : f,
          )
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      setEditingFestivalId(null);
      setFestPendingLogoFile(null);
      setFestRemoveLogo(false);
      setNotice(logoWarning ?? dict.admin.festivalUpdated);
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteUser = (user: AdminUserRowDTO) => {
    setPendingConfirm({
      title: dict.admin.deleteUser,
      message: dict.admin.deleteUserConfirm(user.username),
      confirmLabel: dict.admin.deleteUser,
      onConfirm: () => executeDeleteUser(user),
    });
  };

  const executeDeleteEdition = async (festivalId: string, editionId: string) => {
    setError(null);
    setBusyKey(`del-ed-${editionId}`);
    try {
      const res = await adminDeleteEditionAction(editionId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCatalog((prev) =>
        prev.map((f) =>
          f.id === festivalId
            ? { ...f, editions: f.editions.filter((ed) => ed.id !== editionId) }
            : f,
        ),
      );
      setStats((prev) => ({ ...prev, totalEditions: Math.max(0, prev.totalEditions - 1) }));
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteEdition = (
    festivalId: string,
    festivalName: string,
    editionId: string,
    year: number,
  ) => {
    setPendingConfirm({
      title: dict.admin.deleteEdition,
      message: dict.admin.deleteEditionConfirm(festivalName, year),
      confirmLabel: dict.admin.deleteEdition,
      onConfirm: () => executeDeleteEdition(festivalId, editionId),
    });
  };

  const executeDeleteFestival = async (festival: CatalogFestivalDTO) => {
    setError(null);
    setBusyKey(`del-fest-${festival.id}`);
    try {
      const res = await adminDeleteFestivalAction(festival.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCatalog((prev) => prev.filter((f) => f.id !== festival.id));
      setEditingFestivalId((prev) => (prev === festival.id ? null : prev));
      setStats((prev) => ({
        ...prev,
        totalFestivals: Math.max(0, prev.totalFestivals - 1),
        totalEditions: Math.max(0, prev.totalEditions - festival.editions.length),
      }));
      router.refresh();
    } catch {
      setError(dict.common.unexpectedError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteFestival = (festival: CatalogFestivalDTO) => {
    setPendingConfirm({
      title: dict.admin.deleteFestival,
      message: dict.admin.deleteFestivalConfirm(festival.name),
      confirmLabel: dict.admin.deleteFestival,
      onConfirm: () => executeDeleteFestival(festival),
    });
  };

  const filteredUsers = userQuery.trim()
    ? users.filter((u) => {
        const needle = userQuery.trim().toLowerCase();
        return u.username.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle);
      })
    : users;

  const filteredCatalog = catalogQuery.trim()
    ? catalog.filter((fest) => {
        const needle = catalogQuery.trim().toLowerCase();
        return (
          fest.name.toLowerCase().includes(needle) ||
          (fest.location?.toLowerCase().includes(needle) ?? false) ||
          fest.editions.some(
            (ed) =>
              String(ed.year).includes(needle) ||
              (ed.location?.toLowerCase().includes(needle) ?? false),
          )
        );
      })
    : catalog;

  return (
    <main className="w-full">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-4 py-6 sm:px-6">
        <div>
          <PageHeading className="font-display text-[clamp(2rem,5vw,3.4rem)] font-extrabold uppercase leading-[0.95] tracking-[-0.03em]">
            {dict.admin.title}
          </PageHeading>
          <p className="mt-2 font-serif text-[1.15rem] italic text-ink-muted">
            {dict.admin.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <HairlineButton
            variant={activeTab === "invitations" ? "default" : "acid"}
            size="md"
            onClick={() => {
              setError(null);
              setNotice(null);
              setActiveTab("invitations");
            }}
          >
            {dict.admin.newInvitationButton}
          </HairlineButton>

          <HairlineButton
            variant={showCreateUser ? "inverted" : "default"}
            size="md"
            onClick={() => {
              setError(null);
              setShowCreateUser((prev) => !prev);
            }}
          >
            {showCreateUser ? dict.common.close : dict.admin.newUserButton}
          </HairlineButton>
        </div>
      </div>

      {/* Structural 1px metrics strip */}
      <div className="grid grid-cols-2 border-b border-line sm:grid-cols-5">
        {[
          { label: dict.admin.statUsers, value: `${stats.activeUsers}/${stats.totalUsers}` },
          { label: dict.admin.statActiveSessions, value: String(stats.activeSessions) },
          { label: dict.admin.statFestivals, value: String(stats.totalFestivals) },
          { label: dict.admin.statEditions, value: String(stats.totalEditions) },
          { label: dict.admin.statArtists, value: String(stats.totalArtists) },
        ].map((item, idx) => (
          <div
            key={item.label}
            className={`px-5 py-4 sm:px-6 ${idx % 2 === 0 ? "border-r border-line" : ""} ${
              idx < 4 ? "border-b border-line sm:border-b-0 sm:border-r sm:border-line" : ""
            } ${idx === 4 ? "col-span-2 border-r-0 sm:col-span-1" : ""}`}
          >
            <div className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted">
              {item.label}
            </div>
            <div className="mt-1 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {initialLegacyBlobCounts && initialLegacyBlobCounts.total > 0 ? (
        <AdminBlobMigrationBanner initialCounts={initialLegacyBlobCounts} />
      ) : null}

      {stats.openFeedback > 0 && activeTab !== "feedback" ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-acid bg-surface px-4 py-3 sm:px-6"
        >
          <p className="font-mono text-xs text-ink">
            {dict.feedback.adminBannerMessage(stats.openFeedback)}
          </p>
          <HairlineButton
            size="sm"
            variant="acid"
            onClick={() => {
              setError(null);
              setNotice(null);
              setActiveTab("feedback");
            }}
          >
            {dict.feedback.adminBannerAction}
          </HairlineButton>
        </div>
      ) : null}

      {/* Inline Create User form */}
      {showCreateUser ? (
        <form
          onSubmit={(event) => void handleCreateUser(event)}
          className="border-b border-line-strong bg-surface px-5 py-5 sm:px-6"
        >
          <h2 className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink">
            {dict.admin.createUserTitle}
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-username`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.auth.usernameLabel}
              </label>
              <input
                id={`${formId}-username`}
                type="text"
                required
                value={newUsername}
                onChange={(event) => setNewUsername(event.target.value)}
                placeholder={dict.auth.usernamePlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-email`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.auth.emailLabel}
              </label>
              <input
                id={`${formId}-email`}
                type="email"
                required
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                placeholder={dict.auth.emailPlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-password`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.auth.passwordLabel}
              </label>
              <input
                id={`${formId}-password`}
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder={dict.auth.passwordPlaceholder}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${formId}-role`}
                className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
              >
                {dict.admin.roleLabel}
              </label>
              <select
                id={`${formId}-role`}
                value={newRole}
                onChange={(event) => setNewRole(event.target.value as UserRole)}
                className="border border-line bg-bg px-3 py-2 font-mono text-xs uppercase text-ink focus:border-acid focus:outline-none"
              >
                <option value="USER">{dict.account.roleUser}</option>
                <option value="ADMIN">{dict.account.roleAdmin}</option>
              </select>
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <HairlineButton
              type="submit"
              variant="acid"
              size="md"
              disabled={busyKey === "create-user"}
            >
              {dict.admin.createUserSubmit}
            </HairlineButton>
          </div>
        </form>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="border-b border-line-strong bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="border-b border-acid bg-surface px-5 py-3 font-mono text-xs text-ink sm:px-6"
        >
          {notice}
        </p>
      ) : null}

      {/* Tabs: Users | Invitations | Catalog | Artists | Feedback */}
      <div role="tablist" className="grid grid-cols-2 border-b border-line sm:grid-cols-5">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "users"}
          onClick={() => setActiveTab("users")}
          className={`cursor-pointer border-b border-r border-line px-4 py-3 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors sm:border-b-0 ${
            activeTab === "users"
              ? "bg-acid font-semibold text-acid-ink"
              : "text-ink-muted hover:bg-surface hover:text-ink"
          }`}
        >
          {dict.admin.tabUsers(users.length)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "invitations"}
          onClick={() => setActiveTab("invitations")}
          className={`cursor-pointer border-b border-line px-4 py-3 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors sm:border-b-0 sm:border-r ${
            activeTab === "invitations"
              ? "bg-acid font-semibold text-acid-ink"
              : "text-ink-muted hover:bg-surface hover:text-ink"
          }`}
        >
          {dict.admin.tabInvitations(invitations.length)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "catalog"}
          onClick={() => setActiveTab("catalog")}
          className={`cursor-pointer border-b border-r border-line px-4 py-3 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors sm:border-b-0 ${
            activeTab === "catalog"
              ? "bg-acid font-semibold text-acid-ink"
              : "text-ink-muted hover:bg-surface hover:text-ink"
          }`}
        >
          {dict.admin.tabCatalog(catalog.length)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "artists"}
          onClick={() => setActiveTab("artists")}
          className={`cursor-pointer border-b border-line px-4 py-3 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors sm:border-b-0 sm:border-r ${
            activeTab === "artists"
              ? "bg-acid font-semibold text-acid-ink"
              : "text-ink-muted hover:bg-surface hover:text-ink"
          }`}
        >
          {dict.admin.tabArtists(stats.totalArtists)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "feedback"}
          onClick={() => setActiveTab("feedback")}
          className={`col-span-2 flex cursor-pointer items-center justify-center gap-2 px-4 py-3 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors sm:col-span-1 ${
            activeTab === "feedback"
              ? "bg-acid font-semibold text-acid-ink"
              : "text-ink-muted hover:bg-surface hover:text-ink"
          }`}
        >
          <span>{dict.admin.tabFeedback(stats.openFeedback)}</span>
          {stats.openFeedback > 0 && activeTab !== "feedback" ? (
            <span aria-hidden="true" className="h-2 w-2 shrink-0 bg-acid" />
          ) : null}
        </button>
      </div>

      {/* TAB 1: Users */}
      {activeTab === "users" ? (
        <section>
          <div className="border-b border-line px-5 py-3 sm:px-6">
            <input
              type="search"
              value={userQuery}
              onChange={(event) => setUserQuery(event.target.value)}
              placeholder={dict.admin.filterUsersPlaceholder}
              className="w-full bg-transparent font-mono text-xs text-ink placeholder:text-ink-muted focus:outline-none"
            />
          </div>

          <ul>
            {filteredUsers.map((user, idx) => {
              const isSelf = user.id === currentUserId;
              const isResetOpen = resetTargetId === user.id;
              return (
                <li key={user.id} className="border-b border-line">
                  <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[0.68rem] uppercase tracking-[0.06em]">
                        <span className="text-ink-muted">{String(idx + 1).padStart(2, "0")}</span>
                        <span
                          className={
                            user.role === "ADMIN"
                              ? "bg-acid px-1.5 py-0.5 font-semibold text-acid-ink"
                              : "border border-line px-1.5 py-0.5 text-ink-muted"
                          }
                        >
                          {user.role}
                        </span>
                        <span
                          className={
                            user.isActive
                              ? "border border-line px-1.5 py-0.5 text-ink"
                              : "border border-line-strong bg-surface px-1.5 py-0.5 text-ink-muted line-through"
                          }
                        >
                          {user.isActive ? dict.admin.statusActive : dict.admin.statusSuspended}
                        </span>
                        {isSelf ? (
                          <span className="border border-ink px-1.5 py-0.5 text-ink">
                            {dict.admin.youBadge}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <span className="font-display text-lg font-extrabold tracking-[-0.02em] text-ink">
                          @{user.username}
                        </span>
                        <span className="font-mono text-xs text-ink-muted">{user.email}</span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.66rem] uppercase tracking-[0.05em] text-ink-muted">
                        <span>{dict.admin.editionsStat(user.editionsCount)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{dict.admin.ratedStat(user.ratedArtistsCount)}</span>
                        <span aria-hidden="true">·</span>
                        <span suppressHydrationWarning>
                          {dict.admin.lastLoginLabel}: {formatDate(user.lastLoginAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isSelf ? (
                        <>
                          <HairlineButton
                            size="sm"
                            disabled={busyKey === `role-${user.id}`}
                            onClick={() =>
                              void handleRoleChange(
                                user.id,
                                user.role === "ADMIN" ? "USER" : "ADMIN",
                              )
                            }
                          >
                            {user.role === "ADMIN" ? dict.admin.makeUser : dict.admin.makeAdmin}
                          </HairlineButton>

                          <HairlineButton
                            size="sm"
                            disabled={busyKey === `active-${user.id}`}
                            onClick={() => void handleActiveToggle(user.id, !user.isActive)}
                          >
                            {user.isActive ? dict.admin.suspendUser : dict.admin.activateUser}
                          </HairlineButton>
                        </>
                      ) : null}

                      <HairlineButton
                        size="sm"
                        variant={isResetOpen ? "inverted" : "default"}
                        onClick={() => {
                          setResetTargetId(isResetOpen ? null : user.id);
                          setResetPasswordDraft("");
                        }}
                      >
                        {dict.admin.resetPassword}
                      </HairlineButton>

                      {!isSelf ? (
                        <HairlineButton
                          size="sm"
                          disabled={busyKey === `del-${user.id}`}
                          onClick={() => void handleDeleteUser(user)}
                        >
                          {dict.admin.deleteUser}
                        </HairlineButton>
                      ) : null}
                    </div>
                  </div>

                  {isResetOpen ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface px-5 py-3 sm:px-6">
                      <input
                        type="password"
                        minLength={8}
                        aria-label={dict.admin.resetPasswordPrompt(user.username)}
                        value={resetPasswordDraft}
                        onChange={(event) => setResetPasswordDraft(event.target.value)}
                        placeholder={dict.admin.resetPasswordPrompt(user.username)}
                        className="min-w-[220px] flex-1 border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                      />
                      <HairlineButton
                        variant="acid"
                        size="sm"
                        disabled={resetPasswordDraft.length < 8 || busyKey === `reset-${user.id}`}
                        onClick={() => void handleResetPassword(user.id)}
                      >
                        {dict.admin.resetPasswordSubmit}
                      </HairlineButton>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* TAB 2: Invitation Links */}
      {activeTab === "invitations" ? (
        <section>
          <form
            onSubmit={(event) => void handleCreateInvitation(event)}
            className="border-b border-line bg-surface px-5 py-5 sm:px-6"
          >
            <h2 className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink">
              {dict.admin.invitationsTitle}
            </h2>
            <p className="mt-1 font-serif text-[1.02rem] italic text-ink-muted">
              {dict.admin.invitationsDescription}
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${formId}-invite-uses`}
                  className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.admin.invitationMaxUsesLabel}
                </label>
                <select
                  id={`${formId}-invite-uses`}
                  value={String(inviteMaxUses)}
                  onChange={(event) => setInviteMaxUses(Number(event.target.value))}
                  className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                >
                  {INVITATION_USES_OPTIONS.map((count) => (
                    <option key={count} value={String(count)}>
                      {dict.admin.invitationUseOption(count)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${formId}-invite-duration`}
                  className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                >
                  {dict.admin.invitationDurationLabel}
                </label>
                <select
                  id={`${formId}-invite-duration`}
                  value={inviteDuration}
                  onChange={(event) => setInviteDuration(event.target.value as InvitationDuration)}
                  className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-acid focus:outline-none"
                >
                  {INVITATION_DURATIONS.map((duration) => (
                    <option key={duration} value={duration}>
                      {getDurationLabel(duration)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end sm:justify-start">
                <HairlineButton
                  type="submit"
                  variant="acid"
                  size="md"
                  disabled={busyKey === "create-invite"}
                >
                  {busyKey === "create-invite"
                    ? dict.admin.creatingInvitation
                    : dict.admin.createInvitationSubmit}
                </HairlineButton>
              </div>
            </div>

            {latestCreatedInvite && latestCreatedInvite.status === "ACTIVE" ? (
              <div
                data-latest-invite-box
                className="mt-4 flex flex-col gap-2 border border-acid bg-bg p-3 sm:flex-row sm:items-center"
              >
                <input
                  type="text"
                  readOnly
                  aria-label={dict.admin.invitationsTitle}
                  value={buildInviteUrl(latestCreatedInvite.token)}
                  onClick={(event) => event.currentTarget.select()}
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs text-ink focus:outline-none"
                />
                <ShareButton
                  size="sm"
                  variant="acid"
                  url={buildInviteUrl(latestCreatedInvite.token)}
                  title={dict.admin.invitationsTitle}
                  text={dict.share.invitationText}
                />
              </div>
            ) : null}
          </form>

          {invitations.length === 0 ? (
            <p className="px-5 py-8 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.admin.invitationsEmpty}
            </p>
          ) : (
            <ul>
              {invitations.map((invite, idx) => (
                <li key={invite.id} className="border-b border-line px-5 py-4 sm:px-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[0.68rem] uppercase tracking-[0.06em]">
                        <span className="text-ink-muted">{String(idx + 1).padStart(2, "0")}</span>
                        <span
                          className={
                            invite.status === "ACTIVE"
                              ? "bg-acid px-1.5 py-0.5 font-semibold text-acid-ink"
                              : "border border-line px-1.5 py-0.5 text-ink-muted"
                          }
                        >
                          {getInvitationStatusLabel(invite.status)}
                        </span>
                        <span className="border border-line px-1.5 py-0.5 text-ink">
                          {dict.admin.invitationUsesStat(invite.usedCount, invite.maxUses)}
                        </span>
                      </div>

                      <div className="mt-1.5 truncate font-mono text-xs text-ink">
                        {buildInviteUrl(invite.token)}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.66rem] uppercase tracking-[0.05em] text-ink-muted">
                        <span suppressHydrationWarning>
                          {dict.admin.invitationCreatedLabel}: {formatDate(invite.createdAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span suppressHydrationWarning>
                          {dict.admin.invitationExpiresLabel}: {formatDate(invite.expiresAt)}
                        </span>
                        {invite.createdByUsername ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>@{invite.createdByUsername}</span>
                          </>
                        ) : null}
                      </div>

                      {invite.registeredUsernames.length > 0 ? (
                        <div className="mt-1 font-mono text-[0.66rem] text-ink-muted">
                          {dict.admin.invitationUsedByLabel}:{" "}
                          {invite.registeredUsernames.map((name) => `@${name}`).join(", ")}
                        </div>
                      ) : null}
                    </div>

                    {invite.status === "ACTIVE" ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ShareButton
                          size="sm"
                          url={buildInviteUrl(invite.token)}
                          title={dict.admin.invitationsTitle}
                          text={dict.share.invitationText}
                        />
                        <HairlineButton
                          size="sm"
                          disabled={busyKey === `revoke-invite-${invite.id}`}
                          onClick={() => void handleRevokeInvitation(invite)}
                        >
                          {dict.admin.revokeInvitation}
                        </HairlineButton>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* TAB 3: Global Catalog Moderation */}
      {activeTab === "catalog" ? (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 sm:px-6">
            <search className="min-w-[200px] flex-1">
              <input
                type="search"
                name="catalogQuery"
                aria-label={dict.admin.filterCatalogPlaceholder}
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                placeholder={dict.admin.filterCatalogPlaceholder}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full bg-transparent font-mono text-xs text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </search>
            <HairlineButton
              variant={showCreateFestival ? "inverted" : "acid"}
              size="sm"
              onClick={openCreateFestival}
            >
              {showCreateFestival ? dict.admin.cancelEdit : dict.catalog.createNewFestivalButton}
            </HairlineButton>
          </div>

          {showCreateFestival ? (
            <form
              aria-labelledby={`${formId}-create-fest-heading`}
              onSubmit={(event) => void handleCreateFestival(event)}
              className="border-b border-line-strong bg-surface px-5 py-5 sm:px-6"
            >
              <h2
                id={`${formId}-create-fest-heading`}
                className="font-mono text-[0.74rem] font-semibold uppercase tracking-[0.08em] text-ink"
              >
                {dict.festivals.createSubmit}
              </h2>
              <p className="mt-1 font-serif text-[0.95rem] italic text-ink-muted">
                {dict.admin.editFestivalDescription}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-new-fest-name`}
                    className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.importer.nameLabel}
                  </label>
                  <input
                    id={`${formId}-new-fest-name`}
                    name="name"
                    type="text"
                    required
                    maxLength={120}
                    value={newFestName}
                    onChange={(event) => setNewFestName(event.target.value)}
                    placeholder={dict.importer.namePlaceholder}
                    className="border border-line bg-bg px-3 py-2 font-sans text-sm text-ink focus-visible:border-acid focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${formId}-new-fest-loc`}
                    className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {dict.catalog.cityLabel}
                  </label>
                  <PlaceAutocomplete
                    id={`${formId}-new-fest-loc`}
                    value={newFestLocationQuery}
                    selectedPlace={newFestSelectedPlace}
                    invalid={newFestLocationInvalid}
                    onInputChange={(nextValue) => {
                      setNewFestLocationQuery(nextValue);
                      setNewFestLocationInvalid(false);
                    }}
                    onSelectPlace={(place) => {
                      setNewFestSelectedPlace(place);
                      setNewFestLocationInvalid(false);
                    }}
                  />
                </div>

                <div className="flex flex-col gap-4 sm:col-span-2">
                  <FestivalLogoField
                    pendingFile={newFestPendingLogoFile}
                    disabled={busyKey === "create-fest"}
                    onSelectFile={(file) => setNewFestPendingLogoFile(file)}
                    onClearLogo={() => setNewFestPendingLogoFile(null)}
                  />

                  <FestivalSocialLinksField
                    rows={newFestSocialRows}
                    onChange={setNewFestSocialRows}
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <HairlineButton
                  type="button"
                  size="sm"
                  onClick={() => setShowCreateFestival(false)}
                >
                  {dict.admin.cancelEdit}
                </HairlineButton>
                <HairlineButton
                  type="submit"
                  variant="acid"
                  size="sm"
                  disabled={busyKey === "create-fest" || newFestName.trim().length === 0}
                >
                  {busyKey === "create-fest" ? dict.importer.creating : dict.festivals.createSubmit}
                </HairlineButton>
              </div>
            </form>
          ) : null}

          {catalog.length === 0 ? (
            <p className="px-5 py-8 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.admin.catalogEmpty}
            </p>
          ) : filteredCatalog.length === 0 ? (
            <p className="px-5 py-8 font-serif text-[1.05rem] italic text-ink-muted sm:px-6">
              {dict.manage.noFilterMatches}
            </p>
          ) : (
            <ul>
              {filteredCatalog.map((festival) => {
                const isEditingFest = editingFestivalId === festival.id;
                const festHeadingId = `${formId}-edit-fest-heading-${festival.id}`;
                return (
                  <li key={festival.id} className="border-b border-line px-5 py-4 sm:px-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <FestivalLogo
                          logoPath={festival.logoPath}
                          name={festival.name}
                          className="bg-surface"
                        />
                        <div>
                          <div className="font-display text-lg font-extrabold uppercase tracking-[-0.02em] text-ink">
                            {festival.name}
                          </div>
                          {festival.location ? (
                            <div className="font-serif text-base italic text-ink-muted">
                              {festival.location}
                            </div>
                          ) : null}
                          {festival.socialLinks && festival.socialLinks.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {festival.socialLinks.map((link) => (
                                <a
                                  key={`${link.type}-${link.url}`}
                                  href={link.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center border border-line bg-surface px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                                >
                                  {getSocialTypeLabel(link.type, dict)} ↗
                                </a>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <HairlineButton
                          size="sm"
                          variant={creatingEditionForId === festival.id ? "inverted" : "default"}
                          aria-expanded={creatingEditionForId === festival.id}
                          onClick={() => openCreateEdition(festival)}
                        >
                          {dict.catalog.newEditionButton}
                        </HairlineButton>
                        <HairlineButton
                          size="sm"
                          variant={isEditingFest ? "inverted" : "default"}
                          aria-expanded={isEditingFest}
                          onClick={() => openEditFestival(festival)}
                        >
                          {dict.admin.editFestival}
                        </HairlineButton>
                        <HairlineButton
                          size="sm"
                          disabled={busyKey === `del-fest-${festival.id}`}
                          onClick={() => void handleDeleteFestival(festival)}
                        >
                          {dict.admin.deleteFestival}
                        </HairlineButton>
                      </div>
                    </div>

                    {isEditingFest ? (
                      <form
                        aria-labelledby={festHeadingId}
                        onSubmit={(event) => void handleUpdateFestival(event, festival)}
                        className="mt-3 border border-line-strong bg-surface p-4"
                      >
                        <h3
                          id={festHeadingId}
                          className="font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink"
                        >
                          {dict.admin.editFestivalTitle(festival.name)}
                        </h3>
                        <p className="mt-1 font-serif text-[0.95rem] italic text-ink-muted">
                          {dict.admin.editFestivalDescription}
                        </p>

                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-fest-name-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.importer.nameLabel}
                            </label>
                            <input
                              id={`${formId}-fest-name-${festival.id}`}
                              name="name"
                              type="text"
                              required
                              maxLength={120}
                              value={festNameDraft}
                              onChange={(event) => setFestNameDraft(event.target.value)}
                              placeholder={dict.importer.namePlaceholder}
                              className="border border-line bg-bg px-3 py-2 font-sans text-sm text-ink focus-visible:border-acid focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-fest-loc-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.importer.locationLabel}
                            </label>
                            <PlaceAutocomplete
                              id={`${formId}-fest-loc-${festival.id}`}
                              value={festLocationQuery}
                              selectedPlace={festSelectedPlace}
                              invalid={festLocationInvalid}
                              onInputChange={(nextValue) => {
                                setFestLocationQuery(nextValue);
                                setFestLocationInvalid(false);
                              }}
                              onSelectPlace={(place) => {
                                setFestSelectedPlace(place);
                                setFestLocationInvalid(false);
                              }}
                            />
                          </div>

                          <div className="flex flex-col gap-4 sm:col-span-2">
                            <FestivalLogoField
                              existingLogoPath={festival.logoPath ?? null}
                              pendingFile={festPendingLogoFile}
                              markedForRemoval={festRemoveLogo}
                              disabled={busyKey === `edit-fest-${festival.id}`}
                              onSelectFile={(file) => {
                                setFestPendingLogoFile(file);
                                setFestRemoveLogo(false);
                              }}
                              onClearLogo={() => {
                                if (festPendingLogoFile) {
                                  setFestPendingLogoFile(null);
                                } else {
                                  setFestRemoveLogo(true);
                                }
                              }}
                            />

                            <FestivalSocialLinksField
                              rows={festSocialRows}
                              onChange={setFestSocialRows}
                            />
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap justify-end gap-2">
                          <HairlineButton
                            type="button"
                            size="sm"
                            onClick={() => setEditingFestivalId(null)}
                          >
                            {dict.admin.cancelEdit}
                          </HairlineButton>
                          <HairlineButton
                            type="submit"
                            variant="acid"
                            size="sm"
                            disabled={
                              busyKey === `edit-fest-${festival.id}` ||
                              festNameDraft.trim().length === 0
                            }
                          >
                            {busyKey === `edit-fest-${festival.id}`
                              ? dict.common.saving
                              : dict.manage.saveDetails}
                          </HairlineButton>
                        </div>
                      </form>
                    ) : null}

                    {creatingEditionForId === festival.id ? (
                      <form
                        aria-labelledby={`${formId}-create-ed-heading-${festival.id}`}
                        onSubmit={(event) => void handleCreateEdition(event, festival)}
                        className="mt-3 border border-line-strong bg-surface p-4"
                      >
                        <h3
                          id={`${formId}-create-ed-heading-${festival.id}`}
                          className="font-mono text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink"
                        >
                          {dict.catalog.createEditionTitle(festival.name)}
                        </h3>
                        <p className="mt-1 font-serif text-[0.95rem] italic text-ink-muted">
                          {dict.admin.editionDetailsDescription}
                        </p>

                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-new-ed-start-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.importer.startDateLabel}
                            </label>
                            <input
                              id={`${formId}-new-ed-start-${festival.id}`}
                              name="startDate"
                              type="date"
                              value={newEdStartDate}
                              onChange={(event) => handleNewEdStartDateChange(event.target.value)}
                              className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-new-ed-end-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.importer.endDateLabel}
                            </label>
                            <input
                              id={`${formId}-new-ed-end-${festival.id}`}
                              name="endDate"
                              type="date"
                              min={newEdStartDate || undefined}
                              value={newEdEndDate}
                              onChange={(event) => setNewEdEndDate(event.target.value)}
                              className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-new-ed-year-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.importer.yearLabel}
                            </label>
                            <input
                              id={`${formId}-new-ed-year-${festival.id}`}
                              name="year"
                              type="number"
                              required
                              min={1950}
                              max={2100}
                              value={newEdYear}
                              onChange={(event) => setNewEdYear(event.target.value)}
                              className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <label
                              htmlFor={`${formId}-new-ed-url-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.manage.autoSync.sourceUrlOptionalLabel}
                            </label>
                            <input
                              id={`${formId}-new-ed-url-${festival.id}`}
                              name="lineupSourceUrl"
                              type="url"
                              autoCorrect="off"
                              autoCapitalize="none"
                              spellCheck={false}
                              value={newEdLineupUrl}
                              onChange={(event) => setNewEdLineupUrl(event.target.value)}
                              placeholder={dict.manage.autoSync.sourceUrlPlaceholder}
                              className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus-visible:border-acid focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <label
                              htmlFor={`${formId}-new-ed-sync-${festival.id}`}
                              className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ink-muted"
                            >
                              {dict.manage.autoSync.intervalLabel}
                            </label>
                            <select
                              id={`${formId}-new-ed-sync-${festival.id}`}
                              name="syncSchedule"
                              value={newEdSyncSchedule}
                              disabled={newEdLineupUrl.trim().length === 0}
                              onChange={(event) =>
                                setNewEdSyncSchedule(
                                  event.target.value as "once" | "12" | "24" | "168",
                                )
                              }
                              className="border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus-visible:border-acid focus:outline-none disabled:opacity-50"
                            >
                              <option value="once">{dict.manage.autoSync.intervalOnce}</option>
                              <option value="12">{dict.manage.autoSync.intervalHours(12)}</option>
                              <option value="24">{dict.manage.autoSync.intervalDays(1)}</option>
                              <option value="168">{dict.manage.autoSync.intervalWeek}</option>
                            </select>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap justify-end gap-2">
                          <HairlineButton
                            type="button"
                            size="sm"
                            onClick={() => setCreatingEditionForId(null)}
                          >
                            {dict.admin.cancelEdit}
                          </HairlineButton>
                          <HairlineButton
                            type="submit"
                            variant="acid"
                            size="sm"
                            disabled={busyKey === `create-ed-${festival.id}`}
                          >
                            {busyKey === `create-ed-${festival.id}`
                              ? newEdLineupUrl.trim().length > 0
                                ? dict.manage.autoSync.creatingAndImporting
                                : dict.importer.creating
                              : dict.catalog.createEditionSubmit}
                          </HairlineButton>
                        </div>
                      </form>
                    ) : null}

                    {festival.editions.length > 0 ? (
                      <div className="mt-3 flex flex-col border-t border-line">
                        {festival.editions.map((ed) => {
                          const dateRangeLabel =
                            ed.startDate || ed.endDate
                              ? formatDateRange(ed.startDate, ed.endDate, ed.year)
                              : null;

                          return (
                            <div
                              key={ed.id}
                              className="border-b border-line py-2.5 last:border-b-0"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                                  <span className="font-semibold text-ink">{ed.year}</span>
                                  {ed.location ? (
                                    <>
                                      <span aria-hidden="true" className="text-ink-muted">
                                        ·
                                      </span>
                                      <span className="text-ink-muted">{ed.location}</span>
                                    </>
                                  ) : null}
                                  {dateRangeLabel ? (
                                    <>
                                      <span aria-hidden="true" className="text-ink-muted">
                                        ·
                                      </span>
                                      <span className="text-ink-muted">{dateRangeLabel}</span>
                                    </>
                                  ) : null}
                                  <span aria-hidden="true" className="text-ink-muted">
                                    ·
                                  </span>
                                  <span className="text-ink-muted">
                                    {dict.workspace.artistsBadgeShort(ed.entriesCount)}
                                  </span>
                                  <span aria-hidden="true" className="text-ink-muted">
                                    ·
                                  </span>
                                  <span className="text-ink-muted">
                                    {dict.admin.followersCount(ed.followersCount)}
                                  </span>
                                  {ed.lineupSourceUrl ? (
                                    <a
                                      href={ed.lineupSourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.06em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
                                    >
                                      URL ↗
                                    </a>
                                  ) : null}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link
                                    href={adminEditionEditPath({
                                      brandSlug: festival.slug,
                                      year: ed.year,
                                    })}
                                    className="inline-flex items-center justify-center border border-line bg-bg px-2.5 py-1 font-mono text-[0.72rem] uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink hover:bg-surface-elevated"
                                  >
                                    {dict.admin.openEditionEditor}
                                  </Link>
                                  <HairlineButton
                                    size="sm"
                                    disabled={busyKey === `del-ed-${ed.id}`}
                                    onClick={() =>
                                      void handleDeleteEdition(
                                        festival.id,
                                        festival.name,
                                        ed.id,
                                        ed.year,
                                      )
                                    }
                                  >
                                    {dict.admin.deleteEdition}
                                  </HairlineButton>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {/* TAB 4: Global Artists */}
      {activeTab === "artists" ? (
        <AdminArtistsPanel
          initialData={initialArtists ?? EMPTY_ADMIN_ARTISTS}
          onTotalArtistsChange={(delta) =>
            setStats((prev) => ({
              ...prev,
              totalArtists: Math.max(0, prev.totalArtists + delta),
            }))
          }
        />
      ) : null}

      {/* TAB 5: User Feedback (Suggestions & Bug Reports) */}
      {activeTab === "feedback" ? (
        <AdminFeedbackPanel
          initialData={initialFeedback ?? EMPTY_ADMIN_FEEDBACK}
          initialHighlightId={initialHighlightFeedbackId}
          onOpenCountChange={(nextOpenCount) =>
            setStats((prev) => ({
              ...prev,
              openFeedback: nextOpenCount,
            }))
          }
        />
      ) : null}

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ""}
        message={pendingConfirm?.message ?? ""}
        confirmLabel={pendingConfirm?.confirmLabel ?? ""}
        busy={Boolean(busyKey)}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          const action = pendingConfirm?.onConfirm;
          setPendingConfirm(null);
          if (action) {
            void action();
          }
        }}
      />
    </main>
  );
}
