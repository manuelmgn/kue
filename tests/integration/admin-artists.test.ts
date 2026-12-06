import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "@/domain/errors";
import { PrismaClient } from "@/generated/prisma/client";
import {
  adminAddArtistAlias,
  adminCreateArtist,
  adminDeleteArtist,
  adminMergeArtists,
  adminRemoveArtistAlias,
  adminResyncArtist,
  adminUpdateArtist,
  listAdminArtists,
  searchCatalogArtists,
} from "@/server/services/artists";
import { updateEntryArtists } from "@/server/services/entries";
import { importFestivalLineup } from "@/server/services/importer";

let tempDir = "";
let mediaDir = "";
let db: PrismaClient;
let testUserId = "";
let testEditionId = "";

beforeAll(async () => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-admin-artists-"));
  mediaDir = path.join(tempDir, "media");
  const dbUrl = `file:${path.join(tempDir, "test.db")}`;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });
  db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

  const user = await db.user.create({
    data: {
      username: "admin_tester",
      normalizedUsername: "admin_tester",
      email: "admin@test.local",
      normalizedEmail: "admin@test.local",
      passwordHash: "hash",
      role: "ADMIN",
    },
  });
  testUserId = user.id;

  const fest = await db.festival.create({
    data: {
      slug: "primavera-sound",
      name: "Primavera Sound",
      normalizedName: "primavera sound",
    },
  });
  const edition = await db.festivalEdition.create({
    data: {
      festivalId: fest.id,
      slug: "primavera-sound-2027",
      year: 2027,
    },
  });
  testEditionId = edition.id;
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("integration: admin artist management & aliases", () => {
  it("creates an unassigned artist with aliases, filters it, and finds it via catalog search", async () => {
    const created = await adminCreateArtist(
      {
        name: "Four Tet",
        aliases: ["KH", "00110100 01010100"],
        country: "GB",
      },
      { db, enqueueSync: false },
    );

    expect(created.name).toBe("Four Tet");
    expect(created.country).toBe("GB");
    expect(created.festivals).toEqual([]);
    expect(created.aliases.map((a) => a.name)).toEqual(["00110100 01010100", "KH"]);

    const unassigned = await listAdminArtists({ filter: "UNASSIGNED", query: "KH" }, db);
    expect(unassigned.items.some((a) => a.id === created.id)).toBe(true);

    const withAliases = await listAdminArtists({ filter: "WITH_ALIASES" }, db);
    expect(withAliases.items.some((a) => a.id === created.id)).toBe(true);

    const searchHits = await searchCatalogArtists(testUserId, "KH", 20, db);
    expect(searchHits.some((a) => a.id === created.id)).toBe(true);
    expect(searchHits.find((a) => a.id === created.id)?.aliases).toContain("KH");

    // Duplicate name or alias is rejected
    await expect(
      adminCreateArtist({ name: "kh" }, { db, enqueueSync: false }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("resolves aliases automatically during lineup import and entry artist editing", async () => {
    const artist = await adminCreateArtist(
      { name: "Aphex Twin", aliases: ["AFX"] },
      { db, enqueueSync: false },
    );

    const importRes = await importFestivalLineup(
      {
        festivalId: testEditionId,
        rows: [
          {
            billingName: "AFX",
            artistNames: ["AFX"],
            subtitle: null,
            day: "Viernes",
            stage: "Main",
            setTime: "23:00",
            included: true,
          },
        ],
      },
      { db, enqueueSync: false, suppressNotifications: true },
    );

    expect(importRes.createdEntriesCount).toBe(1);
    expect(importRes.newArtistsCount).toBe(0);

    const entry = await db.festivalEntry.findFirstOrThrow({
      where: { editionId: testEditionId, billingName: "AFX" },
      include: { artists: true },
    });
    expect(entry.artists).toHaveLength(1);
    expect(entry.artists[0]?.artistId).toBe(artist.id);

    // Editing entry artists with both primary name and alias deduplicates to the same artist
    const updatedEntry = await updateEntryArtists(
      {
        entryId: entry.id,
        billingName: "Aphex Twin / AFX",
        subtitle: null,
        artistNames: ["Aphex Twin", "AFX"],
      },
      { db, enqueueSync: false },
    );
    expect(updatedEntry.artistIds).toEqual([artist.id]);

    // Deleting an artist linked to a festival is blocked
    await expect(
      adminDeleteArtist({ artistId: artist.id }, { db, mediaDir }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("supports renaming with keepOldNameAsAlias, adding/removing aliases, and promoting an alias", async () => {
    const created = await adminCreateArtist({ name: "Caribou" }, { db, enqueueSync: false });

    const withAlias = await adminAddArtistAlias({ artistId: created.id, name: "Daphni" }, { db });
    expect(withAlias.aliases.map((a) => a.name)).toEqual(["Daphni"]);

    // Rename primary to "Manitoba" keeping "Caribou" as alias
    const renamed = await adminUpdateArtist(
      {
        artistId: created.id,
        name: "Manitoba",
        country: "CA",
        keepOldNameAsAlias: true,
      },
      { db },
    );
    expect(renamed.name).toBe("Manitoba");
    expect(renamed.aliases.map((a) => a.name)).toEqual(["Caribou", "Daphni"]);

    // Promote existing alias "Daphni" back to primary name
    const promoted = await adminUpdateArtist(
      {
        artistId: created.id,
        name: "Daphni",
        keepOldNameAsAlias: false,
      },
      { db },
    );
    expect(promoted.name).toBe("Daphni");
    expect(promoted.aliases.map((a) => a.name)).toEqual(["Caribou"]);

    const caribouAlias = promoted.aliases[0];
    expect(caribouAlias).toBeDefined();
    if (!caribouAlias) return;

    const afterRemove = await adminRemoveArtistAlias(
      { artistId: created.id, aliasId: caribouAlias.id },
      { db },
    );
    expect(afterRemove.aliases).toEqual([]);

    // Unassigned artist can be deleted
    const delRes = await adminDeleteArtist({ artistId: created.id }, { db, mediaDir });
    expect(delRes.deleted).toBe(true);
  });

  it("merges two duplicate artists, preserving festival links, ratings, notes, and names as aliases", async () => {
    const target = await adminCreateArtist({ name: "Jamie xx" }, { db, enqueueSync: false });
    const source = await adminCreateArtist(
      { name: "Jamie Smith", aliases: ["Jamie XX (DJ Set)"], country: "GB" },
      { db, enqueueSync: false },
    );

    // Give source an MBID and a festival entry + user rating/notes
    await db.artist.update({
      where: { id: source.id },
      data: { mbid: "11111111-1111-4111-8111-111111111111" },
    });
    await importFestivalLineup(
      {
        festivalId: testEditionId,
        rows: [
          {
            billingName: "Jamie Smith",
            artistNames: ["Jamie Smith"],
            subtitle: null,
            day: "Sábado",
            stage: "Club",
            setTime: "02:00",
            included: true,
          },
        ],
      },
      { db, enqueueSync: false, suppressNotifications: true },
    );
    await db.userArtistState.create({
      data: {
        userId: testUserId,
        artistId: source.id,
        rating: 5,
        notes: "Increíble en directo",
      },
    });
    await db.userArtistState.create({
      data: {
        userId: testUserId,
        artistId: target.id,
        rating: null,
        notes: "Escuchar In Waves",
      },
    });

    const merged = await adminMergeArtists(
      { sourceArtistId: source.id, targetArtistId: target.id },
      { db, mediaDir, enqueueSync: false },
    );

    expect(merged.id).toBe(target.id);
    expect(merged.mbid).toBe("11111111-1111-4111-8111-111111111111");
    expect(merged.country).toBe("GB");
    expect(merged.festivals).toHaveLength(1);
    expect(merged.aliases.map((a) => a.name).sort()).toEqual(["Jamie Smith", "Jamie XX (DJ Set)"]);

    const mergedState = await db.userArtistState.findUniqueOrThrow({
      where: { userId_artistId: { userId: testUserId, artistId: target.id } },
    });
    expect(mergedState.rating).toBe(5);
    expect(mergedState.notes).toContain("Escuchar In Waves");
    expect(mergedState.notes).toContain("Increíble en directo");

    // Source is gone
    const gone = await db.artist.findUnique({ where: { id: source.id } });
    expect(gone).toBeNull();

    // Clear identity resets MBID and marks PENDING
    const cleared = await adminResyncArtist(
      { artistId: target.id, clearIdentity: true },
      { db, enqueueSync: false, mediaDir },
    );
    expect(cleared.mbid).toBeNull();
    expect(cleared.syncStatus).toBe("PENDING");
  });
});
