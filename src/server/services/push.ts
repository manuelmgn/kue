import { createHash } from "node:crypto";
import type { lookup } from "node:dns/promises";
import { waitUntil } from "@vercel/functions";
import * as webpushModule from "web-push";
import type { PushDeviceDTO, PushPreferencesDTO, PushStatusDTO } from "@/components/features/types";
import { DomainError } from "@/domain/errors";
import { ICON_ASSET_VERSION } from "@/domain/manifest";
import {
  buildPushNotificationPayload,
  isGroupNotificationType,
  isLineupNotificationType,
  isReminderNotificationType,
  isSocialNotificationType,
  isValidPushEndpoint,
  type PushNotificationWirePayload,
  parsePushDeviceLabel,
} from "@/domain/push";
import {
  type DeletePushSubscriptionInput,
  deletePushSubscriptionSchema,
  type NotificationPayload,
  type NotificationType,
  type PushSubscriptionInput,
  pushSubscriptionInputSchema,
  type UpdatePushPreferencesInput,
  updatePushPreferencesSchema,
} from "@/domain/schemas";
import type { PrismaClient } from "@/generated/prisma/client";
import { type Locale, normalizeLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getDb } from "@/server/db";
import { cleanEnvString } from "@/server/env";
import { assertPublicHostnameResolvesSafely } from "@/server/url-safety";

const SETTING_VAPID_PUBLIC = "push_vapid_public_key";
const SETTING_VAPID_PRIVATE = "push_vapid_private_key";
const SETTING_VAPID_SUBJECT = "push_vapid_subject";
const DEFAULT_VAPID_SUBJECT = "mailto:admin@kue.app";
const MAX_CONSECUTIVE_FAILURES = 5;

function hashPushEndpointForServer(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 16);
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export type PushSenderFn = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options: {
    TTL: number;
    urgency: "very-low" | "low" | "normal" | "high";
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
  },
) => Promise<unknown>;

const webpush =
  (webpushModule as unknown as { default?: typeof webpushModule }).default ?? webpushModule;

const defaultPushSender: PushSenderFn = (subscription, payload, options) =>
  webpush.sendNotification(subscription, payload, options);

let cachedVapidConfig: VapidConfig | null = null;

export function resetVapidConfigCacheForTests(): void {
  cachedVapidConfig = null;
}

/**
 * Returns the active VAPID keypair. Prefers environment variables
 * (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) and falls back to
 * auto-generating and persisting a keypair in AppSetting so Web Push works
 * out-of-the-box in local, Docker, and Vercel deployments.
 */
export async function getOrCreateVapidConfig(db?: PrismaClient): Promise<VapidConfig> {
  const envPublic = cleanEnvString(process.env.VAPID_PUBLIC_KEY);
  const envPrivate = cleanEnvString(process.env.VAPID_PRIVATE_KEY);
  const envSubject = cleanEnvString(process.env.VAPID_SUBJECT);
  if (envPublic && envPrivate) {
    return {
      publicKey: envPublic,
      privateKey: envPrivate,
      subject: envSubject ?? DEFAULT_VAPID_SUBJECT,
    };
  }

  const isDefaultDb = db === undefined;
  if (cachedVapidConfig && isDefaultDb) {
    return cachedVapidConfig;
  }

  const client = db ?? getDb();
  const rows = await client.appSetting.findMany({
    where: {
      key: { in: [SETTING_VAPID_PUBLIC, SETTING_VAPID_PRIVATE, SETTING_VAPID_SUBJECT] },
    },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const existingPublic = byKey.get(SETTING_VAPID_PUBLIC);
  const existingPrivate = byKey.get(SETTING_VAPID_PRIVATE);
  const existingSubject = byKey.get(SETTING_VAPID_SUBJECT);

  if (existingPublic && existingPrivate) {
    const config: VapidConfig = {
      publicKey: existingPublic,
      privateKey: existingPrivate,
      subject: envSubject ?? existingSubject ?? DEFAULT_VAPID_SUBJECT,
    };
    if (isDefaultDb) {
      cachedVapidConfig = config;
    }
    return config;
  }

  const generated = webpush.generateVAPIDKeys();
  const subject = envSubject ?? DEFAULT_VAPID_SUBJECT;

  await client.$transaction([
    client.appSetting.upsert({
      where: { key: SETTING_VAPID_PUBLIC },
      update: {},
      create: { key: SETTING_VAPID_PUBLIC, value: generated.publicKey },
    }),
    client.appSetting.upsert({
      where: { key: SETTING_VAPID_PRIVATE },
      update: {},
      create: { key: SETTING_VAPID_PRIVATE, value: generated.privateKey },
    }),
    client.appSetting.upsert({
      where: { key: SETTING_VAPID_SUBJECT },
      update: {},
      create: { key: SETTING_VAPID_SUBJECT, value: subject },
    }),
  ]);

  // Re-read in case a concurrent request inserted first
  const persisted = await client.appSetting.findMany({
    where: {
      key: { in: [SETTING_VAPID_PUBLIC, SETTING_VAPID_PRIVATE, SETTING_VAPID_SUBJECT] },
    },
  });
  const persistedByKey = new Map(persisted.map((r) => [r.key, r.value]));
  const config: VapidConfig = {
    publicKey: persistedByKey.get(SETTING_VAPID_PUBLIC) ?? generated.publicKey,
    privateKey: persistedByKey.get(SETTING_VAPID_PRIVATE) ?? generated.privateKey,
    subject: envSubject ?? persistedByKey.get(SETTING_VAPID_SUBJECT) ?? subject,
  };
  if (isDefaultDb) {
    cachedVapidConfig = config;
  }
  return config;
}

async function assertSafePushEndpoint(endpoint: string, lookupImpl?: typeof lookup): Promise<void> {
  if (!isValidPushEndpoint(endpoint)) {
    throw new DomainError("Endpoint de notificación push no válido");
  }
  const verifyDns = Boolean(lookupImpl) || process.env.NODE_ENV !== "test";
  if (verifyDns) {
    const parsed = new URL(endpoint);
    await assertPublicHostnameResolvesSafely(
      parsed.hostname,
      lookupImpl,
      "El endpoint de notificación push",
    );
  }
}

export async function upsertPushSubscription(
  userId: string,
  rawInput: PushSubscriptionInput,
  options: { userAgent?: string | null; db?: PrismaClient; lookupImpl?: typeof lookup } = {},
): Promise<PushDeviceDTO> {
  const input = pushSubscriptionInputSchema.parse(rawInput);
  await assertSafePushEndpoint(input.endpoint, options.lookupImpl);

  const db = options.db ?? getDb();
  const locale: Locale = normalizeLocale(input.locale);
  const userAgent = options.userAgent ? options.userAgent.slice(0, 512) : null;
  const expirationTime =
    typeof input.expirationTime === "number" && Number.isFinite(input.expirationTime)
      ? new Date(input.expirationTime)
      : null;

  const saved = await db.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    update: {
      userId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      expirationTime,
      userAgent,
      locale,
      failureCount: 0,
    },
    create: {
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      expirationTime,
      userAgent,
      locale,
    },
  });

  return {
    id: saved.id,
    label: parsePushDeviceLabel(saved.userAgent),
    locale: saved.locale,
    endpointHash: hashPushEndpointForServer(saved.endpoint),
    createdAt: saved.createdAt.toISOString(),
    lastUsedAt: saved.lastUsedAt ? saved.lastUsedAt.toISOString() : null,
  };
}

export async function removePushSubscription(
  userId: string,
  rawInput: DeletePushSubscriptionInput,
  db: PrismaClient = getDb(),
): Promise<number> {
  const input = deletePushSubscriptionSchema.parse(rawInput);
  if (input.endpoint) {
    const res = await db.pushSubscription.deleteMany({
      where: { userId, endpoint: input.endpoint },
    });
    return res.count;
  }
  if (input.subscriptionId) {
    const res = await db.pushSubscription.deleteMany({
      where: { userId, id: input.subscriptionId },
    });
    return res.count;
  }
  return 0;
}

export async function updatePushSubscriptionLocale(
  userId: string,
  locale: Locale,
  db: PrismaClient = getDb(),
): Promise<void> {
  await db.pushSubscription.updateMany({
    where: { userId },
    data: { locale },
  });
}

export async function updatePushPreferences(
  userId: string,
  rawInput: UpdatePushPreferencesInput,
  db: PrismaClient = getDb(),
): Promise<PushPreferencesDTO> {
  const input = updatePushPreferencesSchema.parse(rawInput);
  const updated = await db.user.update({
    where: { id: userId },
    data: {
      ...(input.pushLineupUpdates !== undefined
        ? { pushLineupUpdates: input.pushLineupUpdates }
        : {}),
      ...(input.pushSocialActivity !== undefined
        ? { pushSocialActivity: input.pushSocialActivity }
        : {}),
      ...(input.pushGroupActivity !== undefined
        ? { pushGroupActivity: input.pushGroupActivity }
        : {}),
      ...(input.pushSetReminders !== undefined ? { pushSetReminders: input.pushSetReminders } : {}),
    },
    select: {
      pushLineupUpdates: true,
      pushSocialActivity: true,
      pushGroupActivity: true,
      pushSetReminders: true,
    },
  });
  return updated;
}

export async function getUserPushStatus(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<PushStatusDTO> {
  const [vapid, user, subscriptions] = await Promise.all([
    getOrCreateVapidConfig(db),
    db.user.findUnique({
      where: { id: userId },
      select: {
        pushLineupUpdates: true,
        pushSocialActivity: true,
        pushGroupActivity: true,
        pushSetReminders: true,
      },
    }),
    db.pushSubscription.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        endpoint: true,
        userAgent: true,
        locale: true,
        createdAt: true,
        lastUsedAt: true,
      },
    }),
  ]);

  return {
    vapidPublicKey: vapid.publicKey,
    preferences: {
      pushLineupUpdates: user?.pushLineupUpdates ?? true,
      pushSocialActivity: user?.pushSocialActivity ?? true,
      pushGroupActivity: user?.pushGroupActivity ?? true,
      pushSetReminders: user?.pushSetReminders ?? false,
    },
    devices: subscriptions.map((sub) => ({
      id: sub.id,
      label: parsePushDeviceLabel(sub.userAgent),
      locale: sub.locale,
      endpointHash: hashPushEndpointForServer(sub.endpoint),
      createdAt: sub.createdAt.toISOString(),
      lastUsedAt: sub.lastUsedAt ? sub.lastUsedAt.toISOString() : null,
    })),
  };
}

function getPushErrorStatusCode(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const code = (error as { statusCode?: unknown }).statusCode;
    return typeof code === "number" ? code : null;
  }
  return null;
}

async function deliverToSubscriptions(
  subscriptions: Array<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    locale: string;
    failureCount: number;
  }>,
  buildPayload: (locale: Locale) => PushNotificationWirePayload,
  vapid: VapidConfig,
  options: { db: PrismaClient; sender: PushSenderFn; lookupImpl?: typeof lookup },
): Promise<{ sent: number; failed: number; removed: number }> {
  let sent = 0;
  let failed = 0;
  let removed = 0;

  const toDeleteIds: string[] = [];
  const succeededIds: string[] = [];
  const incrementFailureIds: string[] = [];

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const locale: Locale = normalizeLocale(sub.locale);
      const wirePayload = buildPayload(locale);
      try {
        await assertSafePushEndpoint(sub.endpoint, options.lookupImpl);
        await options.sender(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(wirePayload),
          {
            TTL: 86_400,
            urgency: "normal",
            vapidDetails: {
              subject: vapid.subject,
              publicKey: vapid.publicKey,
              privateKey: vapid.privateKey,
            },
          },
        );
        sent += 1;
        succeededIds.push(sub.id);
      } catch (error) {
        const statusCode = getPushErrorStatusCode(error);
        if (statusCode === 404 || statusCode === 410) {
          removed += 1;
          toDeleteIds.push(sub.id);
        } else {
          failed += 1;
          if (sub.failureCount + 1 >= MAX_CONSECUTIVE_FAILURES) {
            removed += 1;
            toDeleteIds.push(sub.id);
          } else {
            incrementFailureIds.push(sub.id);
          }
        }
      }
    }),
  );

  const ops: Promise<unknown>[] = [];
  if (succeededIds.length > 0) {
    ops.push(
      options.db.pushSubscription.updateMany({
        where: { id: { in: succeededIds } },
        data: { lastUsedAt: new Date(), failureCount: 0 },
      }),
    );
  }
  if (toDeleteIds.length > 0) {
    ops.push(
      options.db.pushSubscription.deleteMany({
        where: { id: { in: toDeleteIds } },
      }),
    );
  }
  if (incrementFailureIds.length > 0) {
    ops.push(
      options.db.pushSubscription.updateMany({
        where: { id: { in: incrementFailureIds } },
        data: { failureCount: { increment: 1 } },
      }),
    );
  }

  if (ops.length > 0) {
    await Promise.allSettled(ops);
  }

  return { sent, failed, removed };
}

export interface PushDispatchItem {
  userId: string;
  type: NotificationType;
  editionId?: string | null;
  payload: NotificationPayload;
}

export async function dispatchPushForNotifications(
  items: PushDispatchItem[],
  options: { db?: PrismaClient; sender?: PushSenderFn } = {},
): Promise<{ sent: number; failed: number; removed: number }> {
  if (items.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }
  // Never make real external network requests to FCM/APNs during automated tests
  // unless an explicit mock sender is injected.
  if (process.env.NODE_ENV === "test" && !options.sender) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const db = options.db ?? getDb();
  const sender = options.sender ?? defaultPushSender;
  const uniqueUserIds = Array.from(new Set(items.map((item) => item.userId)));

  const [vapid, users, unreadGroups] = await Promise.all([
    getOrCreateVapidConfig(db),
    db.user.findMany({
      where: {
        id: { in: uniqueUserIds },
        isActive: true,
        pushSubscriptions: { some: {} },
      },
      select: {
        id: true,
        pushLineupUpdates: true,
        pushSocialActivity: true,
        pushGroupActivity: true,
        pushSetReminders: true,
        pushSubscriptions: {
          select: {
            id: true,
            endpoint: true,
            p256dh: true,
            auth: true,
            locale: true,
            failureCount: true,
          },
        },
      },
    }),
    db.notification.groupBy({
      by: ["userId"],
      where: { userId: { in: uniqueUserIds }, readAt: null },
      _count: { _all: true },
    }),
  ]);

  if (users.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const userById = new Map(users.map((u) => [u.id, u]));
  const unreadByUser = new Map(unreadGroups.map((g) => [g.userId, g._count._all]));

  let totalSent = 0;
  let totalFailed = 0;
  let totalRemoved = 0;

  for (const item of items) {
    const user = userById.get(item.userId);
    if (!user || user.pushSubscriptions.length === 0) {
      continue;
    }
    if (isLineupNotificationType(item.type) && !user.pushLineupUpdates) {
      continue;
    }
    if (isSocialNotificationType(item.type) && !user.pushSocialActivity) {
      continue;
    }
    if (isGroupNotificationType(item.type) && !user.pushGroupActivity) {
      continue;
    }
    if (isReminderNotificationType(item.type) && !user.pushSetReminders) {
      continue;
    }

    const badgeCount = unreadByUser.get(item.userId) ?? 1;
    const res = await deliverToSubscriptions(
      user.pushSubscriptions,
      (locale) =>
        buildPushNotificationPayload({
          type: item.type,
          payload: item.payload,
          dict: getDictionary(locale),
          editionId: item.editionId,
          badgeCount,
        }),
      vapid,
      { db, sender },
    );
    totalSent += res.sent;
    totalFailed += res.failed;
    totalRemoved += res.removed;
  }

  return { sent: totalSent, failed: totalFailed, removed: totalRemoved };
}

/**
 * Schedules non-blocking Web Push delivery using Vercel's waitUntil when available
 * so serverless functions stay alive until FCM/APNs delivery settles.
 */
export function schedulePushDispatch(
  items: PushDispatchItem[],
  options: { db?: PrismaClient; sender?: PushSenderFn } = {},
): void {
  if (items.length === 0) {
    return;
  }
  if (process.env.NODE_ENV === "test" && !options.sender) {
    return;
  }

  const task = dispatchPushForNotifications(items, options).catch((error) => {
    console.error("[KUE] Web Push dispatch failed:", error);
  });

  try {
    waitUntil(task);
  } catch {
    void task;
  }
}

export async function sendTestPushNotification(
  userId: string,
  options: { locale?: Locale; db?: PrismaClient; sender?: PushSenderFn } = {},
): Promise<{ sent: number; failed: number; removed: number; totalDevices: number }> {
  const db = options.db ?? getDb();
  const sender = options.sender ?? defaultPushSender;
  const subscriptions = await db.pushSubscription.findMany({
    where: { userId },
    select: {
      id: true,
      endpoint: true,
      p256dh: true,
      auth: true,
      locale: true,
      failureCount: true,
    },
  });

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0, totalDevices: 0 };
  }

  const vapid = await getOrCreateVapidConfig(db);
  const res = await deliverToSubscriptions(
    subscriptions,
    (subLocale) => {
      const effectiveLocale = options.locale ?? subLocale;
      const dict = getDictionary(effectiveLocale);
      return {
        title: dict.push.testTitle,
        body: dict.push.testBody,
        url: "/notifications",
        tag: "kue-push-test",
        type: "TEST",
        icon: `/icons/icon-192.png?v=${ICON_ASSET_VERSION}`,
        badge: `/icons/badge-96.png?v=${ICON_ASSET_VERSION}`,
        actions: [],
      };
    },
    vapid,
    { db, sender },
  );

  return { ...res, totalDevices: subscriptions.length };
}
