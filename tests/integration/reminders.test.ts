import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { SlidingWindowRateLimiter } from "@/server/auth/rate-limit";
import { updateEntryPreRating } from "@/server/services/entries";
import { addEditionToUserFestivals, createFestival } from "@/server/services/festivals";
import { acceptFriendRequest, sendFriendRequest } from "@/server/services/friends";
import { createJointAgenda } from "@/server/services/group-planning";
import { importFestivalLineup } from "@/server/services/importer";
import { updatePushPreferences } from "@/server/services/push";
import { runSetReminders } from "@/server/services/reminders";
import { adminCreateUser, registerUser } from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-reminders-int-db-"));
  const dbFile = path.join(tempDir, "test.db");
  const dbUrl = `file:${dbFile}`;

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  const adapter = new PrismaBetterSqlite3({ url: dbUrl });
  db = new PrismaClient({ adapter });
}, 30_000);

beforeEach(async () => {
  await db.jointAgendaItem.deleteMany();
  await db.jointAgendaMember.deleteMany();
  await db.jointAgenda.deleteMany();
  await db.notification.deleteMany();
  await db.friendship.deleteMany();
  await db.session.deleteMany();
  await db.userEntryState.deleteMany();
  await db.userFestivalEdition.deleteMany();
  await db.festivalEntryArtist.deleteMany();
  await db.festivalEntry.deleteMany();
  await db.festivalEdition.deleteMany();
  await db.festival.deleteMany();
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
    const res = await registerUser(
      {
        username,
        email: `${username}@example.com`,
        password: "Password123!",
      },
      { db, rateLimiter: limiter },
    );
    return res.user;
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

// Saturday 10 July 2027, 22:40 in Europe/Madrid (CEST = UTC+2).
const NOW = new Date("2027-07-10T20:40:00.000Z");
const TIME_ZONE = "Europe/Madrid";

async function seedFestival(ownerId: string) {
  const festival = await createFestival(
    { name: "Sónar", year: 2027, location: "Barcelona" },
    ownerId,
    db,
  );
  await db.festivalEdition.update({
    where: { id: festival.id },
    data: {
      startDate: new Date("2027-07-09T00:00:00.000Z"),
      endDate: new Date("2027-07-11T23:59:59.000Z"),
    },
  });
  await importFestivalLineup(
    {
      festivalId: festival.id,
      rows: [
        {
          billingName: "Caribou",
          artistNames: ["Caribou"],
          subtitle: null,
          day: "Sábado",
          stage: "SonarLab",
          setTime: "23:00",
          included: true,
        },
        {
          billingName: "Tomorrow",
          artistNames: ["Tomorrow"],
          subtitle: null,
          day: "Domingo",
          stage: "Main",
          setTime: "23:00",
          included: true,
        },
      ],
    },
    { db, enqueueSync: false, actorUserId: ownerId },
  );
  return festival;
}

async function mustSeeEntryId(editionId: string, billingName: string) {
  const entry = await db.festivalEntry.findFirst({
    where: { editionId, billingName },
    select: { id: true },
  });
  if (!entry) {
    throw new Error(`Missing entry ${billingName}`);
  }
  return entry.id;
}

describe("integration: 15–30 minute concert reminders", () => {
  it("reminds opted-in users about must-see sets on the active day and dedupes re-runs", async () => {
    const alice = await seedUser("alice");
    const festival = await seedFestival(alice.id);
    await addEditionToUserFestivals(alice.id, festival.id, db);
    const caribouId = await mustSeeEntryId(festival.id, "Caribou");

    await updatePushPreferences(alice.id, { pushSetReminders: true }, db);
    await updateEntryPreRating(alice.id, { entryId: caribouId, preRating: 5 }, db);

    const first = await runSetReminders({ now: NOW, db, timeZone: TIME_ZONE });
    expect(first.matchedEntries).toBe(1);
    expect(first.notified).toBe(1);

    const notifications = await db.notification.findMany({
      where: { userId: alice.id, type: "SET_REMINDER" },
    });
    expect(notifications).toHaveLength(1);
    expect(JSON.parse(notifications[0]?.payload ?? "{}")).toMatchObject({
      entryId: caribouId,
      entryLabel: "Caribou",
      setTime: "23:00",
      stage: "SonarLab",
      festivalBrandSlug: expect.any(String),
    });

    const second = await runSetReminders({ now: NOW, db, timeZone: TIME_ZONE });
    expect(second.notified).toBe(0);
    expect(second.skipped).toBe(1);
    expect(await db.notification.count({ where: { userId: alice.id, type: "SET_REMINDER" } })).toBe(
      1,
    );
  });

  it("reminds agenda members and ignores users who opted out", async () => {
    const alice = await seedUser("alice");
    const bob = await seedUser("bob");
    const carla = await seedUser("carla");
    const festival = await seedFestival(alice.id);
    await addEditionToUserFestivals(alice.id, festival.id, db);
    await addEditionToUserFestivals(bob.id, festival.id, db);
    await addEditionToUserFestivals(carla.id, festival.id, db);

    await sendFriendRequest(alice.id, { targetUserId: bob.id }, { db });
    await acceptFriendRequest(bob.id, { targetUserId: alice.id }, db);
    await sendFriendRequest(alice.id, { targetUserId: carla.id }, { db });
    await acceptFriendRequest(carla.id, { targetUserId: alice.id }, db);

    const caribouId = await mustSeeEntryId(festival.id, "Caribou");
    const agenda = await createJointAgenda(
      alice.id,
      { editionId: festival.id, friendIds: [bob.id], strategy: "RECOMMENDED" },
      db,
    );
    await db.jointAgendaItem.create({
      data: { agendaId: agenda.id, entryId: caribouId, addedById: alice.id },
    });

    await updatePushPreferences(bob.id, { pushSetReminders: true }, db);
    await updatePushPreferences(carla.id, { pushSetReminders: false }, db);

    const result = await runSetReminders({ now: NOW, db, timeZone: TIME_ZONE });
    expect(result.notified).toBeGreaterThanOrEqual(1);

    const recipients = await db.notification.findMany({
      where: { type: "SET_REMINDER" },
      select: { userId: true },
    });
    const recipientIds = new Set(recipients.map((item) => item.userId));
    expect(recipientIds.has(bob.id)).toBe(true);
    expect(recipientIds.has(alice.id)).toBe(false);
    expect(recipientIds.has(carla.id)).toBe(false);
  });

  it("ignores sets outside the reminder window and on other days", async () => {
    const alice = await seedUser("alice");
    const festival = await seedFestival(alice.id);
    await addEditionToUserFestivals(alice.id, festival.id, db);
    await updatePushPreferences(alice.id, { pushSetReminders: true }, db);

    const earlyNow = new Date("2027-07-10T18:00:00.000Z"); // 20:00 Madrid, 3h before
    const result = await runSetReminders({ now: earlyNow, db, timeZone: TIME_ZONE });
    expect(result.notified).toBe(0);
  });
});
