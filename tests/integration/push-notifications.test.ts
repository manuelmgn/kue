import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { SlidingWindowRateLimiter } from "@/server/auth/rate-limit";
import {
  dispatchPushForNotifications,
  getOrCreateVapidConfig,
  getUserPushStatus,
  type PushSenderFn,
  removePushSubscription,
  resetVapidConfigCacheForTests,
  sendTestPushNotification,
  updatePushPreferences,
  upsertPushSubscription,
} from "@/server/services/push";
import { adminCreateUser, registerUser } from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-push-int-db-"));
  const dbFile = path.join(tempDir, "test.db");
  const dbUrl = `file:${dbFile}`;

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  const adapter = new PrismaBetterSqlite3({ url: dbUrl });
  db = new PrismaClient({ adapter });
});

beforeEach(async () => {
  resetVapidConfigCacheForTests();
  await db.pushSubscription.deleteMany();
  await db.notification.deleteMany();
  await db.session.deleteMany();
  await db.appSetting.deleteMany();
  await db.user.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

async function seedUser(username: string) {
  if ((await db.user.count()) === 0) {
    const limiter = new SlidingWindowRateLimiter(100, 60_000);
    const created = await registerUser(
      {
        username,
        email: `${username}@example.com`,
        password: "Password123!",
      },
      { db, rateLimiter: limiter },
    );
    return created.user;
  }
  return adminCreateUser(
    {
      username,
      email: `${username}@example.com`,
      password: "Password123!",
      role: "USER",
    },
    db,
  );
}

const SAMPLE_SUB = {
  endpoint: "https://web.push.apple.com/QG-test-device-1",
  expirationTime: null,
  keys: {
    p256dh:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
  locale: "gl" as const,
};

describe("Web Push integration (Android & iOS)", () => {
  it("auto-generates and persists a stable VAPID keypair in AppSetting", async () => {
    const first = await getOrCreateVapidConfig(db);
    const second = await getOrCreateVapidConfig(db);

    expect(first.publicKey.length).toBeGreaterThan(20);
    expect(first.privateKey.length).toBeGreaterThan(20);
    expect(second).toEqual(first);
  });

  it("registers, reassigns across accounts on same device, and isolates deletion per user", async () => {
    const alice = await seedUser("alice");
    const bob = await seedUser("bob");

    const savedAlice = await upsertPushSubscription(alice.id, SAMPLE_SUB, {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Safari/604.1",
      db,
    });
    expect(savedAlice.label).toBe("iPhone · Safari");
    expect(savedAlice.locale).toBe("gl");

    // Bob cannot delete Alice's subscription
    const bobRemoved = await removePushSubscription(bob.id, { subscriptionId: savedAlice.id }, db);
    expect(bobRemoved).toBe(0);

    // Same browser logging in as Bob reassigns the endpoint to Bob
    await upsertPushSubscription(bob.id, { ...SAMPLE_SUB, locale: "pt-PT" }, { db });
    const aliceStatus = await getUserPushStatus(alice.id, db);
    const bobStatus = await getUserPushStatus(bob.id, db);
    expect(aliceStatus.devices).toHaveLength(0);
    expect(bobStatus.devices).toHaveLength(1);
    expect(bobStatus.devices[0]?.locale).toBe("pt-PT");
  });

  it("respects user push preferences, localizes payloads, and prunes 410 Gone endpoints", async () => {
    const alice = await seedUser("alice");
    await upsertPushSubscription(alice.id, SAMPLE_SUB, { db });
    await upsertPushSubscription(
      alice.id,
      {
        ...SAMPLE_SUB,
        endpoint: "https://fcm.googleapis.com/fcm/send/expired-android-device",
        locale: "es-ES",
      },
      { db },
    );

    const calls: Array<{ endpoint: string; payload: string }> = [];
    const mockSender: PushSenderFn = vi.fn(async (sub, payload) => {
      calls.push({ endpoint: sub.endpoint, payload });
      if (sub.endpoint.includes("expired-android-device")) {
        const err = new Error("Gone") as Error & { statusCode: number };
        err.statusCode = 410;
        throw err;
      }
    });

    const res = await dispatchPushForNotifications(
      [
        {
          userId: alice.id,
          type: "FRIEND_REQUEST_RECEIVED",
          payload: { actorUsername: "carlos" },
        },
      ],
      { db, sender: mockSender },
    );

    expect(res).toEqual({ sent: 1, failed: 0, removed: 1 });
    expect(calls).toHaveLength(2);
    const appleCall = calls.find((c) => c.endpoint.includes("web.push.apple.com"));
    expect(appleCall).toBeDefined();
    if (!appleCall) {
      throw new Error("Expected Apple push call");
    }
    const parsedApple = JSON.parse(appleCall.payload);
    expect(parsedApple.url).toBe("/u/carlos");
    expect(parsedApple.badge).toContain("/icons/badge-96.png?v=");

    // Expired Android subscription should be pruned automatically
    const statusAfter = await getUserPushStatus(alice.id, db);
    expect(statusAfter.devices).toHaveLength(1);

    // Muting social notifications skips delivery
    await updatePushPreferences(alice.id, { pushSocialActivity: false }, db);
    const mutedRes = await dispatchPushForNotifications(
      [
        {
          userId: alice.id,
          type: "FRIEND_REQUEST_RECEIVED",
          payload: { actorUsername: "diana" },
        },
      ],
      { db, sender: mockSender },
    );
    expect(mutedRes).toEqual({ sent: 0, failed: 0, removed: 0 });

    // Test push still sends to remaining active device
    const testRes = await sendTestPushNotification(alice.id, {
      locale: "es-ES",
      db,
      sender: mockSender,
    });
    expect(testRes.sent).toBe(1);
    expect(testRes.totalDevices).toBe(1);
  });
});
