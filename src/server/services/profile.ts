import type {
  FestivalArchiveItemDTO,
  FestivalSummary,
  FriendRadarPickDTO,
  SharedFestivalMatchDTO,
  SocialPostItemDTO,
  UserPrivacySettingsDTO,
  UserProfileSummaryDTO,
  UserProfileViewDTO,
} from "@/components/features/types";
import { normalizeUsername } from "@/domain/artist-matching";
import { DomainError } from "@/domain/errors";
import { isEditionPast } from "@/domain/festival-dates";
import { normalizeLegacyEntryState } from "@/domain/rating";
import {
  type UpdatePrivacyInput,
  type UpdateProfileInput,
  updatePrivacySchema,
  updateProfileSchema,
} from "@/domain/schemas";
import type { PrismaClient, VisibilityScope } from "@/generated/prisma/client";
import {
  getAvatarUploadRateLimiter,
  type SlidingWindowRateLimiter,
} from "@/server/auth/rate-limit";
import { getDb } from "@/server/db";
import { deleteMediaFile, processAndSaveAvatar } from "@/server/media-storage";
import { getAcceptedFriendIds, getRelationshipBetween } from "@/server/services/friends";
import { toFestivalSummary } from "@/server/services/mappers";

export interface OwnAccountProfileDTO {
  profile: UserProfileSummaryDTO;
  privacy: UserPrivacySettingsDTO;
}

export async function getOwnAccountProfileAndPrivacy(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<OwnAccountProfileDTO> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      displayName: true,
      bio: true,
      location: true,
      avatarPath: true,
      festivalsVisibility: true,
      ratingsVisibility: true,
      notesVisibility: true,
    },
  });

  if (!user) {
    throw new DomainError("Usuario no encontrado");
  }

  return {
    profile: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      bio: user.bio,
      location: user.location,
      avatarPath: user.avatarPath,
    },
    privacy: {
      festivalsVisibility: user.festivalsVisibility,
      ratingsVisibility: user.ratingsVisibility,
      notesVisibility: user.notesVisibility,
    },
  };
}

export async function updateOwnProfile(
  userId: string,
  rawInput: UpdateProfileInput,
  db: PrismaClient = getDb(),
): Promise<UserProfileSummaryDTO> {
  const input = updateProfileSchema.parse(rawInput);

  const data: {
    displayName?: string | null;
    bio?: string;
    location?: string | null;
  } = {};

  if (input.displayName !== undefined) {
    data.displayName = input.displayName && input.displayName.length > 0 ? input.displayName : null;
  }
  if (input.bio !== undefined) {
    data.bio = input.bio;
  }
  if (input.location !== undefined) {
    data.location = input.location && input.location.length > 0 ? input.location : null;
  }

  const updated = await db.user.update({
    where: { id: userId },
    data,
    select: {
      id: true,
      username: true,
      displayName: true,
      bio: true,
      location: true,
      avatarPath: true,
    },
  });

  return updated;
}

export async function updateOwnPrivacy(
  userId: string,
  rawInput: UpdatePrivacyInput,
  db: PrismaClient = getDb(),
): Promise<UserPrivacySettingsDTO> {
  const input = updatePrivacySchema.parse(rawInput);

  const data: {
    festivalsVisibility?: VisibilityScope;
    ratingsVisibility?: VisibilityScope;
    notesVisibility?: VisibilityScope;
  } = {};

  if (input.festivalsVisibility !== undefined) {
    data.festivalsVisibility = input.festivalsVisibility;
  }
  if (input.ratingsVisibility !== undefined) {
    data.ratingsVisibility = input.ratingsVisibility;
  }
  if (input.notesVisibility !== undefined) {
    data.notesVisibility = input.notesVisibility;
  }

  const updated = await db.user.update({
    where: { id: userId },
    data,
    select: {
      festivalsVisibility: true,
      ratingsVisibility: true,
      notesVisibility: true,
    },
  });

  return updated;
}

export async function uploadOwnAvatar(
  userId: string,
  buffer: Buffer,
  options: {
    ipAddress?: string | null;
    db?: PrismaClient;
    mediaDir?: string;
    rateLimiter?: SlidingWindowRateLimiter;
  } = {},
): Promise<{ avatarPath: string }> {
  const db = options.db ?? getDb();
  const limiter = options.rateLimiter ?? getAvatarUploadRateLimiter();
  const limitKey = `avatar:${userId}`;

  const check = limiter.check(limitKey);
  if (!check.allowed) {
    throw new DomainError(
      `Demasiados cambios de avatar seguidos. Espera ${Math.ceil(check.retryAfterSeconds / 60)} min.`,
    );
  }

  const existing = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, avatarPath: true },
  });
  if (!existing) {
    throw new DomainError("Usuario no encontrado");
  }

  limiter.record(limitKey);

  const avatarPath = await processAndSaveAvatar({
    buffer,
    userId,
    previousAvatarPath: existing.avatarPath,
    ...(options.mediaDir !== undefined ? { mediaDir: options.mediaDir } : {}),
  });

  await db.user.update({
    where: { id: userId },
    data: { avatarPath },
  });

  return { avatarPath };
}

export async function removeOwnAvatar(
  userId: string,
  options: { db?: PrismaClient; mediaDir?: string } = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const existing = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, avatarPath: true },
  });
  if (!existing) {
    throw new DomainError("Usuario no encontrado");
  }

  if (existing.avatarPath) {
    await db.user.update({
      where: { id: userId },
      data: { avatarPath: null },
    });
    await deleteMediaFile(existing.avatarPath, options.mediaDir);
  }
}

interface TargetAuthorMeta {
  id: string;
  username: string;
  displayName: string | null;
  avatarPath: string | null;
  festivalsVisibility: VisibilityScope;
  ratingsVisibility: VisibilityScope;
  notesVisibility: VisibilityScope;
}

async function collectPostsForAuthors(
  authors: TargetAuthorMeta[],
  options: { viewerId: string; limit: number; db: PrismaClient },
): Promise<SocialPostItemDTO[]> {
  if (authors.length === 0) {
    return [];
  }

  const { viewerId, limit, db } = options;
  const authorById = new Map(authors.map((a) => [a.id, a]));

  // Personal artist notes and live comments are ALWAYS strictly private.
  // Social feed only exposes numeric ratings (both studio and live).
  const artistReviewAuthorIds = authors
    .filter((a) => a.id === viewerId || a.ratingsVisibility === "FRIENDS")
    .map((a) => a.id);

  const liveReviewAuthorIds = authors
    .filter((a) => a.id === viewerId || a.ratingsVisibility === "FRIENDS")
    .map((a) => a.id);

  // Determine which authors allow festivals
  const festivalAuthorIds = authors
    .filter((a) => a.id === viewerId || a.festivalsVisibility === "FRIENDS")
    .map((a) => a.id);

  const authorMemberships =
    festivalAuthorIds.length > 0
      ? await db.userFestivalEdition.findMany({
          where: { userId: { in: festivalAuthorIds } },
          select: { userId: true, editionId: true },
        })
      : [];
  const allFollowedEditionIds = Array.from(new Set(authorMemberships.map((m) => m.editionId)));

  const [artistStates, entryStates, editionFollows] = await Promise.all([
    artistReviewAuthorIds.length > 0
      ? db.userArtistState.findMany({
          where: {
            userId: { in: artistReviewAuthorIds },
            rating: { not: null },
          },
          orderBy: [{ ratedAt: "desc" }, { updatedAt: "desc" }],
          take: limit * 2,
          include: {
            artist: {
              select: {
                id: true,
                name: true,
                imagePath: true,
                entries:
                  allFollowedEditionIds.length > 0
                    ? {
                        where: { entry: { editionId: { in: allFollowedEditionIds } } },
                        orderBy: { entry: { edition: { year: "desc" } } },
                        select: {
                          entry: {
                            select: {
                              edition: {
                                select: {
                                  id: true,
                                  slug: true,
                                  year: true,
                                  location: true,
                                  festival: { select: { slug: true, name: true } },
                                },
                              },
                            },
                          },
                        },
                      }
                    : {
                        take: 0,
                        select: {
                          entry: {
                            select: {
                              edition: {
                                select: {
                                  id: true,
                                  slug: true,
                                  year: true,
                                  location: true,
                                  festival: { select: { slug: true, name: true } },
                                },
                              },
                            },
                          },
                        },
                      },
              },
            },
          },
        })
      : Promise.resolve([]),
    liveReviewAuthorIds.length > 0
      ? db.userEntryState.findMany({
          where: {
            userId: { in: liveReviewAuthorIds },
            OR: [
              { preRating: { not: null }, status: { not: "DISCARDED" } },
              { liveRating: { not: null } },
            ],
          },
          orderBy: [{ updatedAt: "desc" }],
          take: limit * 2,
          select: {
            userId: true,
            entryId: true,
            preRating: true,
            preRatedAt: true,
            status: true,
            liveRating: true,
            liveRatedAt: true,
            updatedAt: true,
            entry: {
              select: {
                id: true,
                billingName: true,
                day: true,
                stage: true,
                artists: {
                  orderBy: { position: "asc" },
                  take: 1,
                  include: {
                    artist: { select: { id: true, name: true, imagePath: true } },
                  },
                },
                edition: {
                  select: {
                    id: true,
                    slug: true,
                    year: true,
                    location: true,
                    festival: { select: { slug: true, name: true } },
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    festivalAuthorIds.length > 0
      ? db.userFestivalEdition.findMany({
          where: { userId: { in: festivalAuthorIds } },
          orderBy: [{ addedAt: "desc" }],
          take: limit * 2,
          include: {
            edition: {
              select: {
                id: true,
                slug: true,
                year: true,
                location: true,
                festival: { select: { slug: true, name: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const followedEditionsByUser = new Map<string, Set<string>>();
  for (const m of authorMemberships) {
    let set = followedEditionsByUser.get(m.userId);
    if (!set) {
      set = new Set();
      followedEditionsByUser.set(m.userId, set);
    }
    set.add(m.editionId);
  }

  const posts: SocialPostItemDTO[] = [];

  for (const state of artistStates) {
    const author = authorById.get(state.userId);
    if (!author) continue;
    const isSelf = author.id === viewerId;
    const canSeeRatings = isSelf || author.ratingsVisibility === "FRIENDS";

    const visibleRating = canSeeRatings ? state.rating : null;
    if (visibleRating === null) {
      continue;
    }

    const canSeeFestivals = isSelf || author.festivalsVisibility === "FRIENDS";
    const authorSet = followedEditionsByUser.get(author.id);
    const linkedEdition = canSeeFestivals
      ? state.artist.entries.find((link) => authorSet?.has(link.entry.edition.id))?.entry.edition
      : undefined;

    posts.push({
      id: `artist:${state.userId}:${state.artistId}`,
      kind: "ARTIST_REVIEW",
      createdAt: (state.ratedAt ?? state.updatedAt).toISOString(),
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
        avatarPath: author.avatarPath,
      },
      artist: {
        id: state.artist.id,
        name: state.artist.name,
        imagePath: state.artist.imagePath,
      },
      festival: linkedEdition
        ? {
            id: linkedEdition.id,
            slug: linkedEdition.slug,
            brandSlug: linkedEdition.festival.slug,
            name: linkedEdition.festival.name,
            year: linkedEdition.year,
            location: linkedEdition.location,
          }
        : null,
      entry: null,
      rating: visibleRating,
      notes: null,
    });
  }

  for (const state of entryStates) {
    const author = authorById.get(state.userId);
    if (!author) continue;
    const isSelf = author.id === viewerId;
    const canSeeRatings = isSelf || author.ratingsVisibility === "FRIENDS";
    const canSeeFestivals = isSelf || author.festivalsVisibility === "FRIENDS";

    const firstArtist = state.entry.artists[0]?.artist ?? null;
    const ed = state.entry.edition;
    const authorDTO = {
      id: author.id,
      username: author.username,
      displayName: author.displayName,
      avatarPath: author.avatarPath,
    };
    const artistDTO = firstArtist
      ? {
          id: firstArtist.id,
          name: firstArtist.name,
          imagePath: firstArtist.imagePath,
        }
      : null;
    const festivalDTO = canSeeFestivals
      ? {
          id: ed.id,
          slug: ed.slug,
          brandSlug: ed.festival.slug,
          name: ed.festival.name,
          year: ed.year,
          location: ed.location,
        }
      : null;
    const entryDTO = {
      id: state.entry.id,
      billingName: state.entry.billingName,
      day: canSeeFestivals ? state.entry.day : null,
      stage: canSeeFestivals ? state.entry.stage : null,
    };

    const normalizedState = normalizeLegacyEntryState(state.status, state.preRating);
    if (canSeeRatings && normalizedState.preRating !== null) {
      posts.push({
        id: `pre:${state.userId}:${state.entryId}`,
        kind: "ENTRY_PRE_REVIEW",
        createdAt: (state.preRatedAt ?? state.updatedAt).toISOString(),
        author: authorDTO,
        artist: artistDTO,
        festival: festivalDTO,
        entry: entryDTO,
        rating: normalizedState.preRating,
        notes: null,
      });
    }

    if (canSeeRatings && state.liveRating !== null) {
      posts.push({
        id: `live:${state.userId}:${state.entryId}`,
        kind: "LIVE_REVIEW",
        createdAt: (state.liveRatedAt ?? state.updatedAt).toISOString(),
        author: authorDTO,
        artist: artistDTO,
        festival: festivalDTO,
        entry: entryDTO,
        rating: state.liveRating,
        preRating: normalizedState.preRating,
        notes: null,
      });
    }
  }

  for (const follow of editionFollows) {
    const author = authorById.get(follow.userId);
    if (!author) continue;
    const ed = follow.edition;
    posts.push({
      id: `fest:${follow.userId}:${follow.editionId}`,
      kind: "FESTIVAL_ADDED",
      createdAt: follow.addedAt.toISOString(),
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
        avatarPath: author.avatarPath,
      },
      artist: null,
      festival: {
        id: ed.id,
        slug: ed.slug,
        brandSlug: ed.festival.slug,
        name: ed.festival.name,
        year: ed.year,
        location: ed.location,
      },
      entry: null,
      rating: null,
      notes: null,
    });
  }

  posts.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return posts.slice(0, limit);
}

export async function getUserProfileByUsername(
  viewerId: string,
  rawUsername: string,
  db: PrismaClient = getDb(),
): Promise<UserProfileViewDTO | null> {
  let decoded = rawUsername;
  try {
    decoded = decodeURIComponent(rawUsername);
  } catch {
    // Keep raw if malformed percent encoding
  }
  const normalizedUsername = normalizeUsername(decoded.replace(/^@+/, ""));
  if (!normalizedUsername) {
    return null;
  }

  const target = await db.user.findUnique({
    where: { normalizedUsername },
    select: {
      id: true,
      username: true,
      displayName: true,
      bio: true,
      location: true,
      avatarPath: true,
      isActive: true,
      festivalsVisibility: true,
      ratingsVisibility: true,
      notesVisibility: true,
    },
  });

  if (!target?.isActive) {
    return null;
  }

  const rel = await getRelationshipBetween(viewerId, target.id, db);
  const isSelf = rel.status === "SELF";
  const isFriend = rel.status === "FRIENDS";

  const canViewFestivals = isSelf || (isFriend && target.festivalsVisibility === "FRIENDS");
  const canViewRatings = isSelf || (isFriend && target.ratingsVisibility === "FRIENDS");
  const canViewNotes = isSelf || (isFriend && target.notesVisibility === "FRIENDS");
  const canViewActivity =
    isSelf || (isFriend && (canViewFestivals || canViewRatings || canViewNotes));

  const [targetEditions, viewerData, posts, friendsIds] = await Promise.all([
    canViewFestivals
      ? db.festivalEdition.findMany({
          where: { followers: { some: { userId: target.id } } },
          include: {
            festival: { select: { id: true, slug: true, name: true } },
            _count: { select: { entries: true } },
          },
          orderBy: [{ year: "desc" }, { createdAt: "desc" }],
        })
      : Promise.resolve([]),
    isFriend && canViewFestivals
      ? db.user.findUnique({
          where: { id: viewerId },
          select: {
            festivalsVisibility: true,
            editions: { select: { editionId: true } },
          },
        })
      : Promise.resolve(null),
    canViewActivity
      ? collectPostsForAuthors([target], { viewerId, limit: 40, db })
      : Promise.resolve([]),
    isSelf || isFriend ? getAcceptedFriendIds(target.id, db) : Promise.resolve(null),
  ]);

  const festivals: FestivalArchiveItemDTO[] = targetEditions.map((ed) => ({
    ...toFestivalSummary(ed),
    startDate: ed.startDate ? ed.startDate.toISOString().slice(0, 10) : null,
    endDate: ed.endDate ? ed.endDate.toISOString().slice(0, 10) : null,
    entriesCount: ed._count.entries,
  }));

  let sharedFestivals: FestivalSummary[] = [];
  if (isFriend && canViewFestivals && viewerData?.festivalsVisibility === "FRIENDS") {
    const viewerEditionSet = new Set(viewerData.editions.map((e) => e.editionId));
    sharedFestivals = targetEditions
      .filter((ed) => viewerEditionSet.has(ed.id))
      .map(toFestivalSummary);
  }

  return {
    user: {
      id: target.id,
      username: target.username,
      displayName: target.displayName,
      bio: target.bio,
      location: target.location,
      avatarPath: target.avatarPath,
    },
    relationship: rel.status,
    friendshipId: rel.friendshipId,
    privacy: isSelf
      ? {
          festivalsVisibility: target.festivalsVisibility,
          ratingsVisibility: target.ratingsVisibility,
          notesVisibility: target.notesVisibility,
        }
      : null,
    canViewFestivals,
    canViewRatings,
    canViewNotes,
    canViewActivity,
    sharedFestivals,
    festivals,
    posts,
    friendsCount: friendsIds !== null ? friendsIds.length : null,
  };
}

interface AcceptedFriendProfileRow {
  id: string;
  username: string;
  display_name: string | null;
  avatar_path: string | null;
  festivals_visibility: VisibilityScope;
  ratings_visibility: VisibilityScope;
  notes_visibility: VisibilityScope;
}

export async function listFriendsActivityFeed(
  viewerId: string,
  options: { limit?: number; db?: PrismaClient } = {},
): Promise<SocialPostItemDTO[]> {
  const db = options.db ?? getDb();
  const limit = Math.min(Math.max(options.limit ?? 40, 1), 100);

  // Single ANSI SQL JOIN fetches active accepted friends directly (saves 1 sequential roundtrip).
  const friendRows = await db.$queryRaw<AcceptedFriendProfileRow[]>`
    SELECT
      u."id" AS id,
      u."username" AS username,
      u."displayName" AS display_name,
      u."avatarPath" AS avatar_path,
      u."festivalsVisibility" AS festivals_visibility,
      u."ratingsVisibility" AS ratings_visibility,
      u."notesVisibility" AS notes_visibility
    FROM "Friendship" f
    INNER JOIN "User" u
      ON u."id" = CASE
        WHEN f."requesterId" = ${viewerId} THEN f."addresseeId"
        ELSE f."requesterId"
      END
    WHERE f."status" = 'ACCEPTED'
      AND (f."requesterId" = ${viewerId} OR f."addresseeId" = ${viewerId})
      AND u."isActive" = true
  `;

  if (friendRows.length === 0) {
    return [];
  }

  const friends: TargetAuthorMeta[] = friendRows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarPath: row.avatar_path,
    festivalsVisibility: row.festivals_visibility,
    ratingsVisibility: row.ratings_visibility,
    notesVisibility: row.notes_visibility,
  }));

  return collectPostsForAuthors(friends, { viewerId, limit, db });
}

export async function getSocialInsights(
  viewerId: string,
  db: PrismaClient = getDb(),
): Promise<{
  sharedFestivals: SharedFestivalMatchDTO[];
  radarPicks: FriendRadarPickDTO[];
  myEditionIds: string[];
}> {
  const [myMemberships, friendIds] = await Promise.all([
    db.userFestivalEdition.findMany({
      where: { userId: viewerId },
      select: {
        editionId: true,
        edition: {
          select: {
            id: true,
            slug: true,
            year: true,
            location: true,
            startDate: true,
            endDate: true,
            festival: { select: { slug: true, name: true } },
          },
        },
      },
    }),
    getAcceptedFriendIds(viewerId, db),
  ]);

  const myEditionIds = myMemberships.map((m) => m.editionId);
  if (myEditionIds.length === 0 || friendIds.length === 0) {
    return { sharedFestivals: [], radarPicks: [], myEditionIds };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const upcomingMemberships = myMemberships.filter((m) => {
    const ed = m.edition;
    const endIso = ed.endDate ? ed.endDate.toISOString().slice(0, 10) : null;
    const startIso = ed.startDate ? ed.startDate.toISOString().slice(0, 10) : null;
    if (endIso) return endIso >= todayIso;
    if (startIso) return startIso >= todayIso;
    return ed.year >= Number(todayIso.slice(0, 4));
  });
  const targetMemberships = upcomingMemberships.length > 0 ? upcomingMemberships : myMemberships;
  const targetEditionIds = targetMemberships.map((m) => m.editionId);

  const [friends, friendMemberships, targetEntries] = await Promise.all([
    db.user.findMany({
      where: { id: { in: friendIds }, isActive: true },
      select: {
        id: true,
        username: true,
        festivalsVisibility: true,
        ratingsVisibility: true,
      },
    }),
    db.userFestivalEdition.findMany({
      where: {
        userId: { in: friendIds },
        editionId: { in: targetEditionIds },
      },
      select: { userId: true, editionId: true },
    }),
    db.festivalEntry.findMany({
      where: { editionId: { in: targetEditionIds } },
      select: {
        id: true,
        editionId: true,
        billingName: true,
        artists: { select: { artistId: true } },
      },
    }),
  ]);

  const entriesByEdition = new Map<string, typeof targetEntries>();
  for (const entry of targetEntries) {
    const list = entriesByEdition.get(entry.editionId) ?? [];
    list.push(entry);
    entriesByEdition.set(entry.editionId, list);
  }

  const friendById = new Map(friends.map((f) => [f.id, f]));
  const editionById = new Map(
    targetMemberships.map((membership) => [membership.editionId, membership.edition]),
  );
  const entryById = new Map(targetEntries.map((entry) => [entry.id, entry]));
  const targetEntryIds = targetEntries.map((entry) => entry.id);

  const ratingFriendlyIds = friends
    .filter((f) => f.ratingsVisibility === "FRIENDS")
    .map((f) => f.id);

  const [myEntryStates, friendEntryStates] = await Promise.all([
    targetEntryIds.length > 0
      ? db.userEntryState.findMany({
          where: { userId: viewerId, entryId: { in: targetEntryIds } },
          select: { entryId: true, preRating: true, status: true },
        })
      : Promise.resolve([]),
    targetEntryIds.length > 0 && ratingFriendlyIds.length > 0
      ? db.userEntryState.findMany({
          where: {
            userId: { in: ratingFriendlyIds },
            entryId: { in: targetEntryIds },
            preRating: { not: null },
            status: { not: "DISCARDED" },
          },
          select: { userId: true, entryId: true, preRating: true, status: true },
        })
      : Promise.resolve([]),
  ]);
  const myStateByEntry = new Map(myEntryStates.map((s) => [s.entryId, s]));

  // 1. Shared Festivals (average of performance pre-ratings in each shared edition)
  const sharedFestivals: SharedFestivalMatchDTO[] = [];
  for (const m of targetMemberships) {
    const ed = m.edition;
    const sharedFriendIds = friendMemberships
      .filter((fm) => fm.editionId === ed.id)
      .map((fm) => fm.userId)
      .filter((fid) => friendById.get(fid)?.festivalsVisibility === "FRIENDS");

    if (sharedFriendIds.length === 0) continue;

    const editionEntryIds = new Set((entriesByEdition.get(ed.id) ?? []).map((e) => e.id));
    const participantIds = new Set([viewerId, ...sharedFriendIds]);
    const scores: number[] = [];

    for (const entryId of editionEntryIds) {
      const myState = myStateByEntry.get(entryId);
      if (myState) {
        const normalized = normalizeLegacyEntryState(myState.status, myState.preRating);
        if (normalized.preRating !== null) {
          scores.push(normalized.preRating);
        }
      }
    }
    for (const fr of friendEntryStates) {
      const normalized = normalizeLegacyEntryState(fr.status, fr.preRating);
      if (
        normalized.preRating !== null &&
        participantIds.has(fr.userId) &&
        editionEntryIds.has(fr.entryId)
      ) {
        scores.push(normalized.preRating);
      }
    }

    const averageRating =
      scores.length > 0
        ? Math.round((scores.reduce((acc, s) => acc + s, 0) / scores.length) * 10) / 10
        : null;

    sharedFestivals.push({
      editionId: ed.id,
      slug: ed.slug,
      brandSlug: ed.festival.slug,
      name: ed.festival.name,
      year: ed.year,
      location: ed.location,
      friendUsernames: sharedFriendIds
        .map((fid) => friendById.get(fid)?.username)
        .filter((u): u is string => Boolean(u)),
      averageRating,
    });
  }

  // 2. Radar Picks (performances friends want to see that the viewer still has PENDING/LISTENING)
  const backersByEntry = new Map<string, Array<{ username: string; rating: number }>>();
  for (const fr of friendEntryStates) {
    const normalizedFriend = normalizeLegacyEntryState(fr.status, fr.preRating);
    if (normalizedFriend.preRating === null || normalizedFriend.preRating < 4) continue;
    const friend = friendById.get(fr.userId);
    if (!friend) continue;
    const myState = myStateByEntry.get(fr.entryId);
    if (myState) {
      const normalizedMine = normalizeLegacyEntryState(myState.status, myState.preRating);
      if (normalizedMine.preRating !== null || normalizedMine.status === "RATED") {
        continue;
      }
    }
    const list = backersByEntry.get(fr.entryId) ?? [];
    list.push({ username: friend.username, rating: normalizedFriend.preRating });
    backersByEntry.set(fr.entryId, list);
  }

  const radarPicks: FriendRadarPickDTO[] = Array.from(backersByEntry.entries())
    .map(([entryId, backers]) => {
      const entry = entryById.get(entryId);
      if (!entry) return null;
      const edition = editionById.get(entry.editionId);
      if (!edition || isEditionPast(edition, todayIso)) return null;
      const myState = myStateByEntry.get(entryId);
      return {
        entryId,
        billingName: entry.billingName,
        isCollaboration: entry.artists.length > 1,
        editionId: edition.id,
        festivalSlug: edition.slug,
        festivalBrandSlug: edition.festival.slug,
        festivalName: edition.festival.name,
        festivalYear: edition.year,
        yourStatus: myState?.status ?? ("PENDING" as const),
        backers: backers.sort((a, b) => b.rating - a.rating),
      };
    })
    .filter((p): p is FriendRadarPickDTO => p !== null)
    .sort(
      (a, b) => b.backers.length - a.backers.length || a.billingName.localeCompare(b.billingName),
    )
    .slice(0, 8);

  return { sharedFestivals, radarPicks, myEditionIds };
}
