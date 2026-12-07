import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  listFestivalEntries,
  updateEntryPreRating,
  updateEntrySchedule,
} from "@/server/services/entries";
import { addEditionToUserFestivals, createFestival } from "@/server/services/festivals";
import { importFestivalLineup } from "@/server/services/importer";
import { updatePushPreferences } from "@/server/services/push";
import { runSetReminders } from "@/server/services/reminders";
import { adminCreateUser } from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-multislot-int-db-"));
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

afterAll(async () => {
  await db?.$disconnect();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("integration: multi-slot performances and deploy deduplication", () => {
  it("merges duplicate same-form solo acts into one entry with multiple slots while keeping collaborations separate", async () => {
    const user = await adminCreateUser(
      {
        username: "multislot_user",
        email: "multislot@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    await updatePushPreferences(user.id, { pushSetReminders: true }, db);

    const edition = await createFestival(
      {
        name: "Sónar",
        year: 2027,
        location: "Barcelona",
        startDate: new Date("2027-06-18T00:00:00.000Z"),
        endDate: new Date("2027-06-20T00:00:00.000Z"),
      },
      user.id,
      db,
    );

    const importRes = await importFestivalLineup(
      {
        festivalId: edition.id,
        rows: [
          {
            billingName: "Four Tet",
            artistNames: ["Four Tet"],
            subtitle: null,
            day: "Viernes",
            stage: "SonarClub",
            setTime: "22:00",
            included: true,
          },
          {
            billingName: "Four Tet",
            artistNames: ["Four Tet"],
            subtitle: null,
            day: "Sábado",
            stage: "SonarPub",
            setTime: "01:30",
            included: true,
          },
          {
            billingName: "Four Tet & Floating Points",
            artistNames: ["Four Tet", "Floating Points"],
            subtitle: null,
            day: "Sábado",
            stage: "SonarLab",
            setTime: "23:00",
            included: true,
          },
        ],
      },
      { db, enqueueSync: false, suppressNotifications: true },
    );

    // 2 entries: 1 solo (with 2 slots) + 1 collaboration (with 1 slot)
    expect(importRes.createdEntriesCount).toBe(2);

    const entries = await listFestivalEntries(user.id, edition.id, {}, db);
    expect(entries).toHaveLength(2);

    const solo = entries.find((e) => e.billingName === "Four Tet");
    const collab = entries.find((e) => e.billingName === "Four Tet & Floating Points");
    expect(solo).toBeDefined();
    expect(collab).toBeDefined();
    expect(solo?.slots).toEqual([
      { day: "Viernes", stage: "SonarClub", setTime: "22:00" },
      { day: "Sábado", stage: "SonarPub", setTime: "01:30" },
    ]);
    expect(collab?.slots).toEqual([{ day: "Sábado", stage: "SonarLab", setTime: "23:00" }]);

    // Single preRating ("ganas") applies to the solo act as a whole
    if (!solo) throw new Error("solo entry missing");
    await updateEntryPreRating(user.id, { entryId: solo.id, preRating: 5 }, db);

    // Importing a 3rd set time for the same solo act merges into the existing entry
    const secondImport = await importFestivalLineup(
      {
        festivalId: edition.id,
        rows: [
          {
            billingName: "Four Tet",
            artistNames: ["Four Tet"],
            subtitle: null,
            day: "Domingo",
            stage: "SonarVillage",
            setTime: "18:00",
            included: true,
          },
        ],
      },
      { db, enqueueSync: false, suppressNotifications: true },
    );

    expect(secondImport.createdEntriesCount).toBe(0);
    expect(secondImport.updatedEntriesCount).toBe(1);

    const afterSecond = await listFestivalEntries(user.id, edition.id, {}, db);
    const updatedSolo = afterSecond.find((e) => e.id === solo.id);
    expect(updatedSolo?.preRating).toBe(5);
    expect(updatedSolo?.slots).toHaveLength(3);

    // Admin can update slots directly via updateEntrySchedule
    const scheduleRes = await updateEntrySchedule(
      user.id,
      {
        entryId: solo.id,
        slots: [
          { day: "Viernes", stage: "SonarClub", setTime: "22:00" },
          { day: "Domingo", stage: "SonarVillage", setTime: "18:00" },
        ],
      },
      db,
      { allowSharedSchedule: true },
    );
    expect(scheduleRes.slots).toEqual([
      { day: "Viernes", stage: "SonarClub", setTime: "22:00" },
      { day: "Domingo", stage: "SonarVillage", setTime: "18:00" },
    ]);

    // Set reminders trigger for BOTH slots (Friday 22:00 AND Sunday 18:00)
    await addEditionToUserFestivals(user.id, edition.id, db);
    const fridayReminder = await runSetReminders({
      db,
      now: new Date("2027-06-18T19:40:00.000Z"), // 21:40 Europe/Madrid -> 20 min before 22:00
      timeZone: "Europe/Madrid",
    });
    expect(fridayReminder.notified).toBe(1);

    const sundayReminder = await runSetReminders({
      db,
      now: new Date("2027-06-20T15:40:00.000Z"), // 17:40 Europe/Madrid -> 20 min before 18:00
      timeZone: "Europe/Madrid",
    });
    expect(sundayReminder.notified).toBe(1);

    // Re-running on Sunday does NOT send a duplicate reminder
    const sundayAgain = await runSetReminders({
      db,
      now: new Date("2027-06-20T15:45:00.000Z"),
      timeZone: "Europe/Madrid",
    });
    expect(sundayAgain.notified).toBe(0);
    expect(sundayAgain.skipped).toBe(1);
  });

  it("deploy SQL migration automatically merges pre-existing duplicate entries, ratings, and joint agenda items", () => {
    const migDir = mkdtempSync(path.join(os.tmpdir(), "kue-mig-dedup-"));
    const migDbPath = path.join(migDir, "legacy.db");

    try {
      const repoRoot = path.resolve(import.meta.dirname, "../..");
      const migrationsDir = path.join(repoRoot, "prisma/migrations");
      const sqlite = new Database(migDbPath);
      sqlite.pragma("foreign_keys = ON");

      // Apply all migrations prior to 20261207140000_entry_multiple_slots
      const preMigrations = [
        "20261125203511_init",
        "20261126090749_add_festival_location_metadata",
        "20261126113534_add_festival_lineup_auto_sync",
        "20261126140000_multiuser_and_editions",
        "20261126180500_social_profiles_friends_notifications",
        "20261126220000_group_comparisons_and_joint_agendas",
        "20261128000000_invitation_links",
        "20261201000000_add_festival_logo_and_social_links",
        "20261204000000_add_performance_indexes",
        "20261205000000_db_optimization_counters_and_indexes",
        "20261206000000_entry_ratings_and_collaborations",
        "20261206000100_artist_photo_retry_policy",
        "20261206120000_web_push_notifications",
        "20261206160000_artist_aliases",
        "20261206190000_push_groups_and_reminders",
        "20261207120000_user_music_services",
      ];
      for (const name of preMigrations) {
        const sql = readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8");
        sqlite.exec(sql);
      }

      // Seed legacy data with 2 duplicate solo entries + 1 collab entry for the same artist
      sqlite.exec(`
        INSERT INTO "User" ("id", "username", "normalizedUsername", "email", "normalizedEmail", "passwordHash", "updatedAt")
        VALUES ('u1', 'ana', 'ana', 'ana@example.com', 'ana@example.com', 'hash', CURRENT_TIMESTAMP);

        INSERT INTO "Festival" ("id", "slug", "name", "normalizedName", "updatedAt")
        VALUES ('f1', 'primavera', 'Primavera Sound', 'primavera sound', CURRENT_TIMESTAMP);

        INSERT INTO "FestivalEdition" ("id", "festivalId", "slug", "year", "updatedAt")
        VALUES ('ed1', 'f1', 'primavera-2026', 2026, CURRENT_TIMESTAMP);

        INSERT INTO "Artist" ("id", "name", "normalizedName", "updatedAt")
        VALUES
          ('a1', 'Four Tet', 'four tet', CURRENT_TIMESTAMP),
          ('a2', 'Floating Points', 'floating points', CURRENT_TIMESTAMP);

        INSERT INTO "FestivalEntry" ("id", "editionId", "billingName", "day", "stage", "setTime", "sortOrder", "updatedAt")
        VALUES
          ('e_solo_1', 'ed1', 'Four Tet', 'Viernes', 'Main', '22:00', 0, CURRENT_TIMESTAMP),
          ('e_solo_2', 'ed1', 'Four Tet', 'Sábado', 'Club', '02:30', 1, CURRENT_TIMESTAMP),
          ('e_collab', 'ed1', 'Four Tet & Floating Points', 'Domingo', 'Main', '23:00', 2, CURRENT_TIMESTAMP);

        INSERT INTO "FestivalEntryArtist" ("entryId", "artistId", "position")
        VALUES
          ('e_solo_1', 'a1', 0),
          ('e_solo_2', 'a1', 0),
          ('e_collab', 'a1', 0),
          ('e_collab', 'a2', 1);

        INSERT INTO "UserEntryState" ("userId", "entryId", "status", "preRating", "preNotes", "liveNotes", "updatedAt")
        VALUES
          ('u1', 'e_solo_1', 'LISTENING', NULL, 'Escuchar álbum nuevo', '', CURRENT_TIMESTAMP),
          ('u1', 'e_solo_2', 'RATED', 5, 'Imprescindible en directo', '', CURRENT_TIMESTAMP);

        INSERT INTO "JointAgenda" ("id", "editionId", "createdById", "name", "updatedAt")
        VALUES ('ja1', 'ed1', 'u1', 'Grupo', CURRENT_TIMESTAMP);

        INSERT INTO "JointAgendaItem" ("agendaId", "entryId", "addedById", "note", "updatedAt")
        VALUES ('ja1', 'e_solo_2', 'u1', 'Ir juntos', CURRENT_TIMESTAMP);
      `);

      // Verify pre-migration count is 3
      const beforeCount = sqlite
        .prepare(`SELECT "entriesCount" FROM "FestivalEdition" WHERE "id" = 'ed1'`)
        .get() as { entriesCount: number };
      expect(beforeCount.entriesCount).toBe(3);

      // Run our new deploy migration!
      const newMigrationSql = readFileSync(
        path.join(migrationsDir, "20261207140000_entry_multiple_slots", "migration.sql"),
        "utf8",
      );
      sqlite.exec(newMigrationSql);

      // 1. Only 2 entries remain: e_solo_1 (with 2 slots) and e_collab (with 1 slot)
      const remainingEntries = sqlite
        .prepare(
          `SELECT "id", "billingName", "day", "stage", "setTime", "slots" FROM "FestivalEntry" ORDER BY "sortOrder" ASC`,
        )
        .all() as Array<{
        id: string;
        billingName: string;
        day: string | null;
        stage: string | null;
        setTime: string | null;
        slots: string;
      }>;
      expect(remainingEntries).toHaveLength(2);
      expect(remainingEntries[0]?.id).toBe("e_solo_1");
      expect(JSON.parse(remainingEntries[0]?.slots ?? "[]")).toEqual([
        { day: "Viernes", stage: "Main", setTime: "22:00" },
        { day: "Sábado", stage: "Club", setTime: "02:30" },
      ]);
      expect(remainingEntries[1]?.id).toBe("e_collab");
      expect(JSON.parse(remainingEntries[1]?.slots ?? "[]")).toEqual([
        { day: "Domingo", stage: "Main", setTime: "23:00" },
      ]);

      // 2. UserEntryState merged onto e_solo_1 with rating=5, status=RATED, and both notes preserved
      const mergedState = sqlite
        .prepare(
          `SELECT "entryId", "status", "preRating", "preNotes" FROM "UserEntryState" WHERE "userId" = 'u1'`,
        )
        .all() as Array<{
        entryId: string;
        status: string;
        preRating: number | null;
        preNotes: string;
      }>;
      expect(mergedState).toHaveLength(1);
      expect(mergedState[0]?.entryId).toBe("e_solo_1");
      expect(mergedState[0]?.status).toBe("RATED");
      expect(mergedState[0]?.preRating).toBe(5);
      expect(mergedState[0]?.preNotes).toContain("Escuchar álbum nuevo");
      expect(mergedState[0]?.preNotes).toContain("Imprescindible en directo");

      // 3. JointAgendaItem repointed from e_solo_2 -> e_solo_1
      const agendaItems = sqlite
        .prepare(`SELECT "entryId", "note" FROM "JointAgendaItem" WHERE "agendaId" = 'ja1'`)
        .all() as Array<{ entryId: string; note: string }>;
      expect(agendaItems).toEqual([{ entryId: "e_solo_1", note: "Ir juntos" }]);

      // 4. FestivalEdition.entriesCount trigger decremented from 3 -> 2
      const afterCount = sqlite
        .prepare(`SELECT "entriesCount" FROM "FestivalEdition" WHERE "id" = 'ed1'`)
        .get() as { entriesCount: number };
      expect(afterCount.entriesCount).toBe(2);

      sqlite.close();
    } finally {
      rmSync(migDir, { recursive: true, force: true });
    }
  });
});
