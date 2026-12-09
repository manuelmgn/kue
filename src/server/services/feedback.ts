import type {
  AdminFeedbackItemDTO,
  AdminFeedbackListDTO,
  UserFeedbackItemDTO,
} from "@/components/features/types";
import { DomainError } from "@/domain/errors";
import { parsePushDeviceLabel } from "@/domain/push";
import {
  type AdminDeleteFeedbackInput,
  type AdminListFeedbackInput,
  type AdminUpdateFeedbackInput,
  adminDeleteFeedbackSchema,
  adminListFeedbackSchema,
  adminUpdateFeedbackSchema,
  type CreateFeedbackInput,
  createFeedbackSchema,
  type NotificationPayload,
} from "@/domain/schemas";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getFeedbackRateLimiter, type SlidingWindowRateLimiter } from "@/server/auth/rate-limit";
import { invalidateUserBadgesCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db";
import { serializeNotificationPayload } from "@/server/services/notifications";
import { schedulePushDispatch } from "@/server/services/push";

const adminFeedbackInclude = {
  user: {
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarPath: true,
    },
  },
  resolvedBy: {
    select: {
      username: true,
    },
  },
} as const;

type AdminFeedbackRow = Prisma.UserFeedbackGetPayload<{
  include: typeof adminFeedbackInclude;
}>;

function mapUserFeedbackItem(row: {
  id: string;
  type: "SUGGESTION" | "BUG";
  status: "OPEN" | "IN_REVIEW" | "RESOLVED" | "DISMISSED";
  title: string;
  message: string;
  adminNote: string;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}): UserFeedbackItemDTO {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    title: row.title,
    message: row.message,
    adminNote: row.adminNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

function mapAdminFeedbackItem(row: AdminFeedbackRow): AdminFeedbackItemDTO {
  return {
    ...mapUserFeedbackItem(row),
    userId: row.userId,
    authorUsername: row.user.username,
    authorDisplayName: row.user.displayName,
    authorAvatarPath: row.user.avatarPath,
    appVersion: row.appVersion,
    deviceLabel: row.userAgent ? parsePushDeviceLabel(row.userAgent) : null,
    resolvedByUsername: row.resolvedBy?.username ?? null,
  };
}

async function invalidateActiveAdminBadges(db: PrismaClient): Promise<void> {
  const admins = await db.user.findMany({
    where: { role: "ADMIN", isActive: true },
    select: { id: true },
  });
  await Promise.allSettled(admins.map((admin) => invalidateUserBadgesCache(admin.id)));
}

export async function createUserFeedback(
  userId: string,
  rawInput: CreateFeedbackInput,
  options: {
    appVersion?: string | null;
    userAgent?: string | null;
    db?: PrismaClient;
    rateLimiter?: SlidingWindowRateLimiter;
  } = {},
): Promise<UserFeedbackItemDTO> {
  const input = createFeedbackSchema.parse(rawInput);
  const db = options.db ?? getDb();
  const limiter = options.rateLimiter ?? getFeedbackRateLimiter();

  const rateCheck = limiter.check(userId);
  if (!rateCheck.allowed) {
    throw new DomainError(
      `Has enviado demasiados reportes recientemente. Inténtalo de nuevo en ${Math.max(1, Math.ceil(rateCheck.retryAfterSeconds / 60))} min.`,
    );
  }

  const author = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, displayName: true, isActive: true },
  });
  if (!author?.isActive) {
    throw new DomainError("Usuario no encontrado");
  }

  const normalizedAppVersion = options.appVersion?.trim().slice(0, 32) || null;
  const normalizedUserAgent = options.userAgent?.trim().slice(0, 512) || null;

  const created = await db.userFeedback.create({
    data: {
      userId: author.id,
      type: input.type,
      status: "OPEN",
      title: input.title,
      message: input.message,
      appVersion: normalizedAppVersion,
      userAgent: normalizedUserAgent,
    },
  });

  limiter.record(userId);

  const activeAdmins = await db.user.findMany({
    where: {
      role: "ADMIN",
      isActive: true,
      id: { not: author.id },
    },
    select: { id: true },
  });

  if (activeAdmins.length > 0) {
    const payloadObj: NotificationPayload = {
      actorUsername: author.username,
      actorDisplayName: author.displayName,
      feedbackId: created.id,
      feedbackType: created.type,
      feedbackTitle: created.title,
    };
    const serializedPayload = serializeNotificationPayload(payloadObj);

    await db.notification.createMany({
      data: activeAdmins.map((admin) => ({
        userId: admin.id,
        type: "ADMIN_FEEDBACK_RECEIVED" as const,
        actorId: author.id,
        payload: serializedPayload,
      })),
    });

    void Promise.allSettled(activeAdmins.map((admin) => invalidateUserBadgesCache(admin.id)));
    schedulePushDispatch(
      activeAdmins.map((admin) => ({
        userId: admin.id,
        type: "ADMIN_FEEDBACK_RECEIVED",
        payload: payloadObj,
      })),
      { db },
    );
  }

  return mapUserFeedbackItem(created);
}

export async function listOwnFeedback(
  userId: string,
  options: { limit?: number; db?: PrismaClient } = {},
): Promise<UserFeedbackItemDTO[]> {
  const db = options.db ?? getDb();
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

  const rows = await db.userFeedback.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.map(mapUserFeedbackItem);
}

export async function countOpenFeedback(db: PrismaClient = getDb()): Promise<number> {
  return db.userFeedback.count({ where: { status: "OPEN" } });
}

export async function listAdminFeedback(
  rawInput: AdminListFeedbackInput = {},
  db: PrismaClient = getDb(),
): Promise<AdminFeedbackListDTO> {
  const input = adminListFeedbackSchema.parse(rawInput);
  const needle = input.query?.trim() ?? "";

  const conditions: Prisma.UserFeedbackWhereInput[] = [];
  if (input.status !== "ALL") {
    conditions.push({ status: input.status });
  }
  if (input.type !== "ALL") {
    conditions.push({ type: input.type });
  }
  if (needle.length > 0) {
    conditions.push({
      OR: [
        { title: { contains: needle } },
        { message: { contains: needle } },
        { adminNote: { contains: needle } },
        { user: { normalizedUsername: { contains: needle.toLowerCase() } } },
      ],
    });
  }

  const where: Prisma.UserFeedbackWhereInput = conditions.length > 0 ? { AND: conditions } : {};
  const skip = (input.page - 1) * input.pageSize;

  const [total, openCount, rows] = await Promise.all([
    db.userFeedback.count({ where }),
    db.userFeedback.count({ where: { status: "OPEN" } }),
    db.userFeedback.findMany({
      where,
      include: adminFeedbackInclude,
      orderBy: [{ createdAt: "desc" }],
      skip,
      take: input.pageSize,
    }),
  ]);

  return {
    items: rows.map(mapAdminFeedbackItem),
    total,
    openCount,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function updateAdminFeedback(
  adminId: string,
  rawInput: AdminUpdateFeedbackInput,
  db: PrismaClient = getDb(),
): Promise<AdminFeedbackItemDTO> {
  const input = adminUpdateFeedbackSchema.parse(rawInput);
  const existing = await db.userFeedback.findUnique({
    where: { id: input.feedbackId },
    select: { id: true, status: true },
  });
  if (!existing) {
    throw new DomainError("Envío no encontrado");
  }

  const nextStatus = input.status ?? existing.status;
  const isClosing = nextStatus === "RESOLVED" || nextStatus === "DISMISSED";
  const data: Prisma.UserFeedbackUpdateInput = {};

  if (input.status !== undefined) {
    data.status = input.status;
    if (isClosing) {
      data.resolvedBy = { connect: { id: adminId } };
      data.resolvedAt = new Date();
    } else {
      data.resolvedBy = { disconnect: true };
      data.resolvedAt = null;
    }
  }
  if (input.adminNote !== undefined) {
    data.adminNote = input.adminNote;
  }

  const updated = await db.userFeedback.update({
    where: { id: input.feedbackId },
    data,
    include: adminFeedbackInclude,
  });

  if (input.status !== undefined && input.status !== existing.status) {
    void invalidateActiveAdminBadges(db);
  }

  return mapAdminFeedbackItem(updated);
}

export async function deleteAdminFeedback(
  rawInput: AdminDeleteFeedbackInput,
  db: PrismaClient = getDb(),
): Promise<{ id: string; wasOpen: boolean }> {
  const input = adminDeleteFeedbackSchema.parse(rawInput);
  const existing = await db.userFeedback.findUnique({
    where: { id: input.feedbackId },
    select: { id: true, status: true },
  });
  if (!existing) {
    throw new DomainError("Envío no encontrado");
  }

  await db.userFeedback.delete({ where: { id: existing.id } });
  const wasOpen = existing.status === "OPEN";
  if (wasOpen) {
    void invalidateActiveAdminBadges(db);
  }
  return { id: existing.id, wasOpen };
}
