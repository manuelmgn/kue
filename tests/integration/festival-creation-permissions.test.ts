import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { PrismaClient } from "@/generated/prisma/client";
import {
  addEditionToUserFestivals,
  createFestival,
  createFestivalEdition,
  listUserEditions,
  removeEditionFromUserFestivals,
  updateFestivalBrand,
  updateFestivalEdition,
} from "@/server/services/festivals";
import { listUserNotifications } from "@/server/services/notifications";
import { adminCreateUser, adminSetUserActive } from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-fest-perm-int-db-"));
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
  await db.session.deleteMany();
  await db.notification.deleteMany();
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

describe("integration: festival & edition creation permissions", () => {
  it("allows active ADMIN to create festivals/editions, rejects normal USER and inactive ADMIN, and preserves catalog follow for USER", async () => {
    const admin = await adminCreateUser(
      {
        username: "admin_user",
        email: "admin@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    const regularUser = await adminCreateUser(
      {
        username: "normal_user",
        email: "user@example.com",
        password: "Password123!",
        role: "USER",
      },
      db,
    );
    const inactiveAdmin = await adminCreateUser(
      {
        username: "inactive_admin",
        email: "inactive@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    await adminSetUserActive(admin.id, { userId: inactiveAdmin.id, isActive: false }, db);

    // Active ADMIN can create a festival and a subsequent edition
    const created2026 = await createFestival(
      { name: "Rewire", year: 2026, location: "La Haya" },
      admin.id,
      db,
    );
    const created2027 = await createFestivalEdition(
      { festivalId: created2026.festival.id, year: 2027 },
      admin.id,
      db,
    );
    expect(created2027.festival.id).toBe(created2026.festival.id);

    // Normal USER cannot create a festival or an edition
    await expect(
      createFestival({ name: "Primavera", year: 2027 }, regularUser.id, db),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createFestivalEdition(
        { festivalId: created2026.festival.id, year: 2028 },
        regularUser.id,
        db,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Inactive ADMIN cannot create a festival or an edition
    await expect(
      createFestival({ name: "Sonar", year: 2027 }, inactiveAdmin.id, db),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createFestivalEdition(
        { festivalId: created2026.festival.id, year: 2029 },
        inactiveAdmin.id,
        db,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // No unauthorized rows were created
    expect(await db.festival.count()).toBe(1);
    expect(await db.festivalEdition.count()).toBe(2);

    // Normal USER can still add and remove existing catalog editions to/from personal festivals
    await addEditionToUserFestivals(regularUser.id, created2027.id, db);
    const userEditions = await listUserEditions(regularUser.id, db);
    expect(userEditions.map((ed) => ed.id)).toEqual([created2027.id]);

    await removeEditionFromUserFestivals(regularUser.id, created2027.id, db);
    expect(await listUserEditions(regularUser.id, db)).toHaveLength(0);
  });

  it("edits festival brands and annual editions, enforces uniqueness & URL safety, and notifies followers on metadata changes", async () => {
    const admin = await adminCreateUser(
      {
        username: "admin_editor",
        email: "editor@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    const follower = await adminCreateUser(
      {
        username: "follower_one",
        email: "follower@example.com",
        password: "Password123!",
        role: "USER",
      },
      db,
    );

    const rewire2026 = await createFestival(
      {
        name: "Rewire",
        year: 2026,
        location: "La Haya",
        lineupSourceUrl: "https://www.rewirefestival.nl/lineup",
        autoSyncEnabled: true,
      },
      admin.id,
      db,
    );
    const rewire2027 = await createFestivalEdition(
      { festivalId: rewire2026.festival.id, year: 2027 },
      admin.id,
      db,
    );
    const sonar2026 = await createFestival({ name: "Sónar", year: 2026 }, admin.id, db);

    await addEditionToUserFestivals(follower.id, rewire2026.id, db);

    // 1. Update parent Festival brand (name + default location) while keeping slug stable
    const updatedBrand = await updateFestivalBrand(
      {
        festivalId: rewire2026.festival.id,
        name: "Rewire Festival",
        location: "Den Haag",
        locationCountryCode: "NL",
      },
      db,
    );
    expect(updatedBrand.name).toBe("Rewire Festival");
    expect(updatedBrand.slug).toBe("rewire");
    expect(updatedBrand.location).toBe("Den Haag");
    expect(updatedBrand.locationCountryCode).toBe("NL");

    // Duplicate festival brand name is rejected
    await expect(
      updateFestivalBrand({ festivalId: sonar2026.festival.id, name: "rewire festival" }, db),
    ).rejects.toBeInstanceOf(DomainError);

    // 2. Update annual edition metadata (year, dates, location, and lineup URL)
    const updatedEdition = await updateFestivalEdition(
      {
        editionId: rewire2026.id,
        year: 2028,
        location: "Rotterdam",
        locationCountryCode: "NL",
        startDate: new Date("2028-04-06T00:00:00.000Z"),
        endDate: new Date("2028-04-09T00:00:00.000Z"),
        lineupSourceUrl: null,
      },
      db,
      { actorUserId: admin.id },
    );

    expect(updatedEdition.year).toBe(2028);
    expect(updatedEdition.location).toBe("Rotterdam");
    expect(updatedEdition.lineupSourceUrl).toBeNull();
    expect(updatedEdition.autoSyncEnabled).toBe(false);
    expect(updatedEdition.festival.name).toBe("Rewire Festival");

    // Follower (not actor admin) receives FESTIVAL_METADATA_UPDATED notification
    const followerNotifs = await listUserNotifications(follower.id, { db });
    expect(followerNotifs.items.some((n) => n.type === "FESTIVAL_METADATA_UPDATED")).toBe(true);
    const adminNotifs = await listUserNotifications(admin.id, { db });
    expect(adminNotifs.items).toHaveLength(0);

    // Duplicate year within the same festival is rejected
    await expect(
      updateFestivalEdition({ editionId: rewire2027.id, year: 2028 }, db),
    ).rejects.toBeInstanceOf(DomainError);

    // SSRF / localhost lineupSourceUrl is rejected
    await expect(
      updateFestivalEdition(
        {
          editionId: rewire2027.id,
          year: 2027,
          lineupSourceUrl: "http://127.0.0.1:8080/internal",
        },
        db,
      ),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
