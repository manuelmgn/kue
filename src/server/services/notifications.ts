import type { NotificationItemDTO, NotificationsSnapshotDTO } from "@/components/features/types";
import { DomainError } from "@/domain/errors";
import {
  type NotificationIdInput,
  type NotificationPayload,
  type NotificationType,
  notificationIdSchema,
  notificationPayloadSchema,
} from "@/domain/schemas";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  invalidateUserBadgesCache,
  isRuntimeCacheEnabled,
  runtimeCacheGet,
  scheduleRuntimeCacheSet,
  userBadgesCacheTag,
} from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { type PushDispatchItem, schedulePushDispatch } from "@/server/services/push";

const SHELL_BADGES_CACHE_TTL_S = 30;

type DbOrTx = PrismaClient | Prisma.TransactionClient;

export function parseNotificationPayload(raw: string | null | undefined): NotificationPayload {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    const result = notificationPayloadSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function serializeNotificationPayload(payload: NotificationPayload): string {
  const checked = notificationPayloadSchema.parse(payload);
  return JSON.stringify(checked);
}

export async function createNotification(
  params: {
    userId: string;
    type: NotificationType;
    actorId?: string | null;
    editionId?: string | null;
    payload?: NotificationPayload;
  },
  db: DbOrTx = getDb(),
  options: { deferPush?: boolean } = {},
): Promise<PushDispatchItem | null> {
  if (params.actorId && params.actorId === params.userId) {
    return null;
  }

  const normalizedPayload = params.payload ?? {};
  await db.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      actorId: params.actorId ?? null,
      editionId: params.editionId ?? null,
      payload: serializeNotificationPayload(normalizedPayload),
    },
  });

  const pushItem: PushDispatchItem = {
    userId: params.userId,
    type: params.type,
    editionId: params.editionId ?? null,
    payload: normalizedPayload,
  };

  if (!options.deferPush) {
    void invalidateUserBadgesCache(params.userId);
    schedulePushDispatch([pushItem]);
  }
  return pushItem;
}

/**
 * Notifies active followers of a festival edition when new lineup entries or schedule updates
 * are applied. Coalesces into an existing unread notification for the same edition when present.
 */
export async function notifyFestivalLineupUpdated(
  editionId: string,
  counts: { addedCount: number; updatedCount: number },
  options: { excludeUserId?: string | null; db?: PrismaClient } = {},
): Promise<number> {
  if (counts.addedCount <= 0 && counts.updatedCount <= 0) {
    return 0;
  }

  const db = options.db ?? getDb();
  const edition = await db.festivalEdition.findUnique({
    where: { id: editionId },
    select: {
      id: true,
      slug: true,
      year: true,
      festival: { select: { name: true, slug: true } },
      followers: {
        where: {
          user: { isActive: true },
          ...(options.excludeUserId ? { userId: { not: options.excludeUserId } } : {}),
        },
        select: { userId: true },
      },
    },
  });

  if (!edition || edition.followers.length === 0) {
    return 0;
  }

  const recipientIds = edition.followers.map((f) => f.userId);
  const now = new Date();
  let notified = 0;
  const pushItems: PushDispatchItem[] = [];

  await db.$transaction(async (tx) => {
    const existingUnread = await tx.notification.findMany({
      where: {
        userId: { in: recipientIds },
        editionId: edition.id,
        type: "FESTIVAL_LINEUP_UPDATED",
        readAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

    const unreadByUser = new Map<string, (typeof existingUnread)[number]>();
    for (const item of existingUnread) {
      if (!unreadByUser.has(item.userId)) {
        unreadByUser.set(item.userId, item);
      }
    }

    const toInsert: Array<{
      userId: string;
      type: NotificationType;
      editionId: string;
      payload: string;
      createdAt: Date;
    }> = [];

    for (const recipientId of recipientIds) {
      const prev = unreadByUser.get(recipientId);
      if (prev) {
        const prevPayload = parseNotificationPayload(prev.payload);
        const mergedPayload: NotificationPayload = {
          festivalName: edition.festival.name,
          festivalYear: edition.year,
          festivalSlug: edition.slug,
          festivalBrandSlug: edition.festival.slug,
          addedCount: (prevPayload.addedCount ?? 0) + counts.addedCount,
          updatedCount: (prevPayload.updatedCount ?? 0) + counts.updatedCount,
        };
        await tx.notification.update({
          where: { id: prev.id },
          data: {
            payload: serializeNotificationPayload(mergedPayload),
            createdAt: now,
          },
        });
        pushItems.push({
          userId: recipientId,
          type: "FESTIVAL_LINEUP_UPDATED",
          editionId: edition.id,
          payload: mergedPayload,
        });
      } else {
        const freshPayload: NotificationPayload = {
          festivalName: edition.festival.name,
          festivalYear: edition.year,
          festivalSlug: edition.slug,
          festivalBrandSlug: edition.festival.slug,
          addedCount: counts.addedCount,
          updatedCount: counts.updatedCount,
        };
        toInsert.push({
          userId: recipientId,
          type: "FESTIVAL_LINEUP_UPDATED",
          editionId: edition.id,
          payload: serializeNotificationPayload(freshPayload),
          createdAt: now,
        });
        pushItems.push({
          userId: recipientId,
          type: "FESTIVAL_LINEUP_UPDATED",
          editionId: edition.id,
          payload: freshPayload,
        });
      }
      notified += 1;
    }

    if (toInsert.length > 0) {
      await tx.notification.createMany({ data: toInsert });
    }
  });

  void Promise.allSettled(recipientIds.map((uid) => invalidateUserBadgesCache(uid)));
  schedulePushDispatch(pushItems, { db });

  return notified;
}

/**
 * Notifies active followers when festival dates or location change.
 */
export async function notifyFestivalMetadataUpdated(
  editionId: string,
  options: { excludeUserId?: string | null; db?: PrismaClient } = {},
): Promise<number> {
  const db = options.db ?? getDb();
  const edition = await db.festivalEdition.findUnique({
    where: { id: editionId },
    select: {
      id: true,
      slug: true,
      year: true,
      festival: { select: { name: true, slug: true } },
      followers: {
        where: {
          user: { isActive: true },
          ...(options.excludeUserId ? { userId: { not: options.excludeUserId } } : {}),
        },
        select: { userId: true },
      },
    },
  });

  if (!edition || edition.followers.length === 0) {
    return 0;
  }

  const recipientIds = edition.followers.map((f) => f.userId);
  const now = new Date();
  const payloadObj: NotificationPayload = {
    festivalName: edition.festival.name,
    festivalYear: edition.year,
    festivalSlug: edition.slug,
    festivalBrandSlug: edition.festival.slug,
  };
  const payload = serializeNotificationPayload(payloadObj);

  await db.$transaction(async (tx) => {
    const existingUnread = await tx.notification.findMany({
      where: {
        userId: { in: recipientIds },
        editionId: edition.id,
        type: "FESTIVAL_METADATA_UPDATED",
        readAt: null,
      },
      select: { id: true, userId: true },
    });
    const unreadByUser = new Map(existingUnread.map((n) => [n.userId, n.id]));
    const updateIds: string[] = [];
    const toInsert: Array<{
      userId: string;
      type: NotificationType;
      editionId: string;
      payload: string;
      createdAt: Date;
    }> = [];

    for (const recipientId of recipientIds) {
      const existingId = unreadByUser.get(recipientId);
      if (existingId) {
        updateIds.push(existingId);
      } else {
        toInsert.push({
          userId: recipientId,
          type: "FESTIVAL_METADATA_UPDATED",
          editionId: edition.id,
          payload,
          createdAt: now,
        });
      }
    }

    if (updateIds.length > 0) {
      await tx.notification.updateMany({
        where: { id: { in: updateIds } },
        data: { payload, createdAt: now },
      });
    }
    if (toInsert.length > 0) {
      await tx.notification.createMany({ data: toInsert });
    }
  });

  void Promise.allSettled(recipientIds.map((uid) => invalidateUserBadgesCache(uid)));
  schedulePushDispatch(
    recipientIds.map((uid) => ({
      userId: uid,
      type: "FESTIVAL_METADATA_UPDATED",
      editionId: edition.id,
      payload: payloadObj,
    })),
    { db },
  );

  return recipientIds.length;
}

/**
 * When a user adds a festival edition, notifies accepted friends who also follow that edition
 * (only when both users share festival visibility with friends).
 */
export async function notifyFriendsJoinedFestival(
  actorUserId: string,
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<number> {
  const [actor, edition, friendships] = await Promise.all([
    db.user.findUnique({
      where: { id: actorUserId },
      select: {
        id: true,
        username: true,
        displayName: true,
        isActive: true,
        festivalsVisibility: true,
      },
    }),
    db.festivalEdition.findUnique({
      where: { id: editionId },
      select: {
        id: true,
        slug: true,
        year: true,
        festival: { select: { name: true, slug: true } },
      },
    }),
    db.friendship.findMany({
      where: {
        status: "ACCEPTED",
        OR: [{ requesterId: actorUserId }, { addresseeId: actorUserId }],
      },
      select: { requesterId: true, addresseeId: true },
    }),
  ]);

  if (!actor?.isActive || actor.festivalsVisibility !== "FRIENDS" || !edition) {
    return 0;
  }

  const friendIds = friendships.map((f) =>
    f.requesterId === actorUserId ? f.addresseeId : f.requesterId,
  );
  if (friendIds.length === 0) {
    return 0;
  }

  const matchingFollowers = await db.userFestivalEdition.findMany({
    where: {
      editionId: edition.id,
      userId: { in: friendIds },
      user: {
        isActive: true,
        festivalsVisibility: "FRIENDS",
      },
    },
    select: { userId: true },
  });

  if (matchingFollowers.length === 0) {
    return 0;
  }

  const targetIds = matchingFollowers.map((m) => m.userId);
  const payloadObj: NotificationPayload = {
    actorUsername: actor.username,
    actorDisplayName: actor.displayName,
    festivalName: edition.festival.name,
    festivalYear: edition.year,
    festivalSlug: edition.slug,
    festivalBrandSlug: edition.festival.slug,
  };
  const payload = serializeNotificationPayload(payloadObj);

  const createdRecipientIds = await db.$transaction(async (tx) => {
    const existingUnread = await tx.notification.findMany({
      where: {
        userId: { in: targetIds },
        actorId: actor.id,
        editionId: edition.id,
        type: "FRIEND_JOINED_FESTIVAL",
        readAt: null,
      },
      select: { userId: true },
    });
    const alreadyNotified = new Set(existingUnread.map((n) => n.userId));
    const toCreate = targetIds.filter((uid) => !alreadyNotified.has(uid));
    if (toCreate.length === 0) {
      return [] as string[];
    }

    await tx.notification.createMany({
      data: toCreate.map((recipientId) => ({
        userId: recipientId,
        type: "FRIEND_JOINED_FESTIVAL" as const,
        actorId: actor.id,
        editionId: edition.id,
        payload,
      })),
    });

    return toCreate;
  });

  if (createdRecipientIds.length > 0) {
    void Promise.allSettled(createdRecipientIds.map((uid) => invalidateUserBadgesCache(uid)));
    schedulePushDispatch(
      createdRecipientIds.map((uid) => ({
        userId: uid,
        type: "FRIEND_JOINED_FESTIVAL",
        editionId: edition.id,
        payload: payloadObj,
      })),
      { db },
    );
  }

  return createdRecipientIds.length;
}

export async function getUnreadNotificationCount(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<number> {
  return db.notification.count({
    where: { userId, readAt: null },
  });
}

interface ShellBadgeRow {
  unread_notifications: number | bigint;
  incoming_requests: number | bigint;
  open_feedback?: number | bigint;
}

export interface ShellBadgeCounts {
  unreadNotifications: number;
  incomingRequests: number;
  openFeedback: number;
}

/**
 * Fetches navigation shell badge counts in 1 single SQL roundtrip,
 * backed by a 30s per-user Vercel Runtime Cache invalidated on mutations.
 */
export async function getShellBadgeCounts(
  userId: string,
  db: PrismaClient = getDb(),
  options: { isAdmin?: boolean } = {},
): Promise<ShellBadgeCounts> {
  const isAdmin = Boolean(options.isAdmin);
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `user:${userId}:badges:${isAdmin ? "admin" : "user"}:v2`;
  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<ShellBadgeCounts>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const rows = isAdmin
    ? await db.$queryRaw<ShellBadgeRow[]>`
        SELECT
          (SELECT COUNT(*) FROM "Notification" WHERE "userId" = ${userId} AND "readAt" IS NULL) AS unread_notifications,
          (
            SELECT COUNT(*)
            FROM "Friendship" f
            INNER JOIN "User" u ON u."id" = f."requesterId"
            WHERE f."addresseeId" = ${userId} AND f."status" = 'PENDING' AND u."isActive" = true
          ) AS incoming_requests,
          (SELECT COUNT(*) FROM "UserFeedback" WHERE "status" = 'OPEN') AS open_feedback
      `
    : await db.$queryRaw<ShellBadgeRow[]>`
        SELECT
          (SELECT COUNT(*) FROM "Notification" WHERE "userId" = ${userId} AND "readAt" IS NULL) AS unread_notifications,
          (
            SELECT COUNT(*)
            FROM "Friendship" f
            INNER JOIN "User" u ON u."id" = f."requesterId"
            WHERE f."addresseeId" = ${userId} AND f."status" = 'PENDING' AND u."isActive" = true
          ) AS incoming_requests
      `;

  const row = rows[0];
  const result: ShellBadgeCounts = {
    unreadNotifications: row ? Number(row.unread_notifications) : 0,
    incomingRequests: row ? Number(row.incoming_requests) : 0,
    openFeedback: isAdmin && row?.open_feedback !== undefined ? Number(row.open_feedback) : 0,
  };

  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(cacheKey, result, {
      ttl: SHELL_BADGES_CACHE_TTL_S,
      tags: [userBadgesCacheTag(userId)],
      name: "user-shell-badges",
    });
  }

  return result;
}

export async function listUserNotifications(
  userId: string,
  options: { limit?: number; db?: PrismaClient } = {},
): Promise<NotificationsSnapshotDTO> {
  const db = options.db ?? getDb();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);

  const [unreadCount, rows] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
  ]);

  const requestActorIds = Array.from(
    new Set(
      rows
        .filter((r) => r.type === "FRIEND_REQUEST_RECEIVED" && r.actorId)
        .map((r) => r.actorId as string),
    ),
  );

  const pendingByRequester = new Map<string, string>();
  if (requestActorIds.length > 0) {
    const pendingRows = await db.friendship.findMany({
      where: {
        addresseeId: userId,
        requesterId: { in: requestActorIds },
        status: "PENDING",
      },
      select: { id: true, requesterId: true },
    });
    for (const p of pendingRows) {
      pendingByRequester.set(p.requesterId, p.id);
    }
  }

  const items: NotificationItemDTO[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    actorId: row.actorId,
    editionId: row.editionId,
    payload: parseNotificationPayload(row.payload),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    pendingFriendshipId:
      row.type === "FRIEND_REQUEST_RECEIVED" && row.actorId
        ? (pendingByRequester.get(row.actorId) ?? null)
        : null,
  }));

  return { unreadCount, items };
}

export async function markNotificationRead(
  userId: string,
  rawInput: NotificationIdInput,
  db: PrismaClient = getDb(),
): Promise<void> {
  const input = notificationIdSchema.parse(rawInput);
  const existing = await db.notification.findUnique({
    where: { id: input.notificationId },
    select: { id: true, userId: true, readAt: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new DomainError("Notificación no encontrada");
  }
  if (!existing.readAt) {
    await db.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
    await invalidateUserBadgesCache(userId);
  }
}

export async function markAllNotificationsRead(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<number> {
  const res = await db.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  await invalidateUserBadgesCache(userId);
  return res.count;
}
