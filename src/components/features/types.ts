import type { EntryScheduleSlot } from "@/domain/entry-slots";
import type { PendingLineupDiff } from "@/domain/lineup-diff";
import type {
  ArtistStatus,
  FeedbackStatus,
  FeedbackType,
  FestivalSocialLink,
  FriendshipStatus,
  LineupSyncMode,
  NotificationPayload,
  NotificationType,
  ReleaseType,
  SyncStatus,
  UserRole,
  VisibilityScope,
} from "@/domain/schemas";

export interface AuthUserDTO {
  id: string;
  username: string;
  email: string;
  role: UserRole;
}

export interface FestivalSummary {
  id: string;
  festivalId: string;
  brandSlug: string;
  slug: string;
  name: string;
  year: number;
  location: string | null;
}

export interface FestivalArchiveItemDTO extends FestivalSummary {
  startDate: string | null;
  endDate: string | null;
  entriesCount: number;
  lineupSourceUrl?: string | null;
  logoPath?: string | null;
  socialLinks?: FestivalSocialLink[];
}

export interface CatalogEditionItemDTO {
  id: string;
  festivalId: string;
  slug: string;
  year: number;
  location: string | null;
  locationProvince?: string | null;
  locationRegion?: string | null;
  locationCountry?: string | null;
  locationCountryCode?: string | null;
  locationLatitude?: number | null;
  locationLongitude?: number | null;
  locationPlaceId?: string | null;
  startDate: string | null;
  endDate: string | null;
  lineupSourceUrl?: string | null;
  entriesCount: number;
  followersCount: number;
  isAdded: boolean;
}

export interface CatalogFestivalDTO {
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
  logoPath?: string | null;
  socialLinks?: FestivalSocialLink[];
  editions: CatalogEditionItemDTO[];
}

export interface FestivalEditDTO extends FestivalSummary {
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
  autoSyncEnabled: boolean;
  autoSyncMode: LineupSyncMode;
  syncIntervalHours: number;
  lastLineupSyncAt: string | null;
  lastLineupSyncError: string | null;
  pendingLineupDiff: PendingLineupDiff | null;
  existingYears: number[];
}

export interface HomeEntryItemDTO {
  entryId: string;
  festivalId: string;
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots?: EntryScheduleSlot[];
  isCollaboration: boolean;
  preRating: number | null;
  status: ArtistStatus;
  preNotes: string;
  liveRating: number | null;
  liveNotes: string;
  imagePath: string | null;
  artists: LineupArtistSummary[];
  festivalSlug: string;
  festivalBrandSlug: string;
  festivalName: string;
  festivalYear: number;
  isFestivalPast?: boolean;
}

export interface LineupArtistSummary {
  id: string;
  name: string;
  country: string | null;
  imagePath: string | null;
  rating: number | null;
  notes: string;
  syncStatus: SyncStatus;
}

export interface LineupEntryDTO {
  id: string;
  festivalId: string;
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots?: EntryScheduleSlot[];
  status: ArtistStatus;
  preRating: number | null;
  preNotes: string;
  liveRating: number | null;
  liveNotes: string;
  isFestivalPast?: boolean;
  artists: LineupArtistSummary[];
}

export interface AlbumDTO {
  id: string;
  mbid?: string | null;
  title: string;
  releaseYear: number | null;
  releaseType: ReleaseType;
  coverPath: string | null;
  isPinned: boolean;
  artistCredit?: string | null;
}

export interface FestivalAppearanceDTO {
  entryId: string;
  festivalId: string;
  festivalSlug: string;
  festivalBrandSlug: string;
  festivalName: string;
  festivalYear: number;
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots?: EntryScheduleSlot[];
  preRating: number | null;
  status: ArtistStatus;
  isCollaboration: boolean;
  liveRating: number | null;
  liveNotes: string;
  isInMyFestivals?: boolean;
}

export interface ArtistDetailDTO {
  id: string;
  name: string;
  aliases?: string[];
  mbid: string | null;
  country: string | null;
  bio: string | null;
  imagePath: string | null;
  rating: number | null;
  notes: string;
  syncStatus: SyncStatus;
  syncError: string | null;
  albums: AlbumDTO[];
  festivals: FestivalAppearanceDTO[];
  friendReviews: FriendArtistReviewDTO[];
}

export interface EntryDetailArtistDTO {
  id: string;
  name: string;
  mbid: string | null;
  country: string | null;
  bio: string | null;
  imagePath: string | null;
  rating: number | null;
  notes: string;
  syncStatus: SyncStatus;
  syncError: string | null;
  albums: AlbumDTO[];
  appearances: FestivalAppearanceDTO[];
}

export interface FriendEntryReviewDTO {
  userId: string;
  username: string;
  displayName: string | null;
  avatarPath: string | null;
  preRating: number | null;
  liveRating: number | null;
  updatedAt: string;
}

export interface EntryDetailDTO {
  id: string;
  festivalId: string;
  festivalSlug: string;
  festivalBrandSlug: string;
  festivalName: string;
  festivalYear: number;
  isFestivalPast: boolean;
  isInMyFestivals?: boolean;
  billingName: string;
  subtitle: string | null;
  day: string | null;
  stage: string | null;
  setTime: string | null;
  slots?: EntryScheduleSlot[];
  status: ArtistStatus;
  preRating: number | null;
  preNotes: string;
  liveRating: number | null;
  liveNotes: string;
  jointAlbums: AlbumDTO[];
  individualShelves: Array<{
    artistId: string;
    artistName: string;
    albums: AlbumDTO[];
  }>;
  artists: EntryDetailArtistDTO[];
  friendReviews: FriendEntryReviewDTO[];
}

export type RelationshipStatus =
  | "SELF"
  | "NONE"
  | "OUTGOING_PENDING"
  | "INCOMING_PENDING"
  | "FRIENDS";

export interface UserPrivacySettingsDTO {
  festivalsVisibility: VisibilityScope;
  ratingsVisibility: VisibilityScope;
  notesVisibility: VisibilityScope;
}

export interface UserProfileSummaryDTO {
  id: string;
  username: string;
  displayName: string | null;
  bio: string;
  location: string | null;
  avatarPath: string | null;
}

export interface FriendListItemDTO extends UserProfileSummaryDTO {
  friendshipId: string;
  status: FriendshipStatus;
  direction: "OUTGOING" | "INCOMING";
  sharedFestivalsCount: number;
  createdAt: string;
}

export interface UserSearchResultDTO extends UserProfileSummaryDTO {
  relationship: RelationshipStatus;
  friendshipId: string | null;
}

export type SocialPostKind =
  | "ARTIST_REVIEW"
  | "ENTRY_PRE_REVIEW"
  | "LIVE_REVIEW"
  | "FESTIVAL_ADDED";

export interface SocialPostItemDTO {
  id: string;
  kind: SocialPostKind;
  createdAt: string;
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarPath: string | null;
  };
  artist: {
    id: string;
    name: string;
    imagePath: string | null;
    status?: ArtistStatus;
  } | null;
  festival: {
    id: string;
    slug: string;
    brandSlug: string;
    name: string;
    year: number;
    location: string | null;
    logoPath?: string | null;
  } | null;
  entry: {
    id: string;
    billingName: string;
    day: string | null;
    stage: string | null;
  } | null;
  rating: number | null;
  preRating?: number | null;
  notes: string | null;
}

export interface GlobalArtistSearchItemDTO {
  id: string;
  name: string;
  aliases?: string[];
  country: string | null;
  imagePath: string | null;
  rating: number | null;
  festivals: Array<{
    editionId: string;
    slug: string;
    brandSlug: string;
    name: string;
    year: number;
    isInMyFestivals: boolean;
    isCollaboration: boolean;
    preRating: number | null;
    status: ArtistStatus;
  }>;
}

export interface AdminArtistAliasDTO {
  id: string;
  name: string;
}

export interface AdminArtistFestivalAppearanceDTO {
  editionId: string;
  festivalName: string;
  festivalBrandSlug: string;
  editionSlug: string;
  year: number;
}

export interface AdminArtistRowDTO {
  id: string;
  name: string;
  aliases: AdminArtistAliasDTO[];
  mbid: string | null;
  country: string | null;
  imagePath: string | null;
  imageLocked: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  albumsCount: number;
  ratingsCount: number;
  festivals: AdminArtistFestivalAppearanceDTO[];
  createdAt: string;
}

export interface AdminArtistListDTO {
  items: AdminArtistRowDTO[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SharedFestivalMatchDTO {
  editionId: string;
  slug: string;
  brandSlug: string;
  name: string;
  year: number;
  location: string | null;
  friendUsernames: string[];
  averageRating: number | null;
}

export interface FriendRadarPickDTO {
  entryId: string;
  billingName: string;
  isCollaboration: boolean;
  editionId: string;
  festivalSlug: string;
  festivalBrandSlug: string;
  festivalName: string;
  festivalYear: number;
  yourStatus: ArtistStatus;
  backers: Array<{ username: string; rating: number }>;
}

export interface FriendArtistReviewDTO {
  userId: string;
  username: string;
  displayName: string | null;
  avatarPath: string | null;
  rating: number | null;
  notes: string | null;
  liveRating: number | null;
  liveNotes: string | null;
  festivalName: string | null;
  festivalYear: number | null;
  updatedAt: string;
}

export interface UserProfileViewDTO {
  user: UserProfileSummaryDTO;
  relationship: RelationshipStatus;
  friendshipId: string | null;
  privacy: UserPrivacySettingsDTO | null;
  canViewFestivals: boolean;
  canViewRatings: boolean;
  canViewNotes: boolean;
  canViewActivity: boolean;
  sharedFestivals: FestivalSummary[];
  festivals: FestivalArchiveItemDTO[];
  posts: SocialPostItemDTO[];
  friendsCount: number | null;
}

export interface NotificationItemDTO {
  id: string;
  type: NotificationType;
  actorId: string | null;
  editionId: string | null;
  payload: NotificationPayload;
  readAt: string | null;
  createdAt: string;
  pendingFriendshipId: string | null;
}

export interface NotificationsSnapshotDTO {
  unreadCount: number;
  items: NotificationItemDTO[];
}

export interface PushPreferencesDTO {
  pushLineupUpdates: boolean;
  pushSocialActivity: boolean;
  pushGroupActivity: boolean;
  pushSetReminders: boolean;
}

export interface PushDeviceDTO {
  id: string;
  label: string;
  locale: string;
  endpointHash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PushStatusDTO {
  vapidPublicKey: string;
  preferences: PushPreferencesDTO;
  devices: PushDeviceDTO[];
}

export type InvitationStatus = "ACTIVE" | "EXHAUSTED" | "EXPIRED" | "REVOKED";

export interface InvitationLinkDTO {
  id: string;
  token: string;
  maxUses: number;
  usedCount: number;
  remainingUses: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  status: InvitationStatus;
  createdByUsername: string | null;
  registeredUsernames: string[];
}

export type InviteValidationResult =
  | {
      status: "valid";
      id: string;
      maxUses: number;
      usedCount: number;
      remainingUses: number;
      expiresAt: string;
    }
  | {
      status: "missing" | "invalid" | "expired" | "exhausted" | "revoked";
    };

export interface PublicUserDTO {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminUserRowDTO extends PublicUserDTO {
  editionsCount: number;
  ratedArtistsCount: number;
  activeSessionsCount: number;
}

export interface AdminDashboardStatsDTO {
  totalUsers: number;
  activeUsers: number;
  adminUsers: number;
  activeSessions: number;
  totalFestivals: number;
  totalEditions: number;
  totalArtists: number;
  activeInvitations: number;
  openFeedback: number;
}

export interface UserFeedbackItemDTO {
  id: string;
  type: FeedbackType;
  status: FeedbackStatus;
  title: string;
  message: string;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface AdminFeedbackItemDTO extends UserFeedbackItemDTO {
  userId: string;
  authorUsername: string;
  authorDisplayName: string | null;
  authorAvatarPath: string | null;
  appVersion: string | null;
  deviceLabel: string | null;
  resolvedByUsername: string | null;
}

export interface AdminFeedbackListDTO {
  items: AdminFeedbackItemDTO[];
  total: number;
  openCount: number;
  page: number;
  pageSize: number;
}

export interface LegacyBlobArtworkCounts {
  artists: number;
  albums: number;
  total: number;
}
