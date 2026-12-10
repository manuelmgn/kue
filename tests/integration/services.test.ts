import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "@/domain/errors";
import { parseRawLineup } from "@/domain/lineup-parser";
import { PrismaClient } from "@/generated/prisma/client";
import {
  disambiguateArtist,
  getArtistDetail,
  updateAlbumPin,
  updateArtistNotes,
  updateArtistRating,
} from "@/server/services/artists";
import {
  getEntryDetail,
  listFestivalEntries,
  updateEntryArtists,
  updateEntryPreNotes,
  updateEntryPreRating,
  updateEntrySchedule,
  updateEntryStatus,
} from "@/server/services/entries";
import {
  createFestival,
  listEditionHomeEntries,
  listHomeEntries,
} from "@/server/services/festivals";
import { importFestivalLineup } from "@/server/services/importer";
import { toFestivalSummary } from "@/server/services/mappers";

let tempDir = "";
let db: PrismaClient;
let testUserId = "";

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-int-db-"));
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
  await db.session.deleteMany();
  await db.userEntryState.deleteMany();
  await db.userAlbumState.deleteMany();
  await db.userArtistState.deleteMany();
  await db.userFestivalEdition.deleteMany();
  await db.festivalEntryArtist.deleteMany();
  await db.festivalEntry.deleteMany();
  await db.album.deleteMany();
  await db.artist.deleteMany();
  await db.festivalEdition.deleteMany();
  await db.festival.deleteMany();
  await db.user.deleteMany();

  const user = await db.user.create({
    data: {
      username: "tester",
      normalizedUsername: "tester",
      email: "tester@example.com",
      normalizedEmail: "tester@example.com",
      passwordHash: "scrypt$16384$8$1$00$00",
      role: "ADMIN",
    },
  });
  testUserId = user.id;
});

afterAll(async () => {
  await db.$disconnect();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("integration: services against real database", () => {
  it("persists structured location metadata and dates on FestivalEdition without exposing extra fields in summary", async () => {
    const rewire = await createFestival(
      {
        name: "Rewire",
        year: 2027,
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        startDate: new Date("2027-04-08T00:00:00.000Z"),
        endDate: new Date("2027-04-11T00:00:00.000Z"),
      },
      testUserId,
      db,
    );

    expect(rewire.location).toBe("La Haya");
    expect(rewire.locationProvince).toBe("Gemeente Den Haag");
    expect(rewire.locationRegion).toBe("Holanda Meridional");
    expect(rewire.locationCountry).toBe("Países Bajos");
    expect(rewire.locationCountryCode).toBe("NL");
    expect(rewire.locationLatitude).toBeCloseTo(52.07667);
    expect(rewire.locationLongitude).toBeCloseTo(4.29861);
    expect(rewire.locationPlaceId).toBe("2747373");
    expect(rewire.startDate?.toISOString().slice(0, 10)).toBe("2027-04-08");
    expect(rewire.endDate?.toISOString().slice(0, 10)).toBe("2027-04-11");

    const summary = toFestivalSummary(rewire);
    expect(summary).toEqual({
      id: rewire.id,
      festivalId: rewire.festival.id,
      brandSlug: "rewire",
      slug: "rewire-2027",
      name: "Rewire",
      year: 2027,
      location: "La Haya",
    });
  });

  it("deduplicates artists across multiple festivals and builds cross-festival history", async () => {
    const rewire = await createFestival(
      { name: "Rewire", year: 2027, location: "La Haya" },
      testUserId,
      db,
    );
    const unsound = await createFestival(
      { name: "Unsound", year: 2026, location: "Cracovia" },
      testUserId,
      db,
    );

    const rewireRows = parseRawLineup(
      "Tim Hecker | Viernes 09 | Grote Kerk\nSarah Davachi 'The Will of Tongues' | Domingo 11 | Lutherse Kerk",
    ).map((r) => ({ ...r, included: true }));

    const unsoundRows = parseRawLineup("TIM HECKER | Saturday | Hotel Forum").map((r) => ({
      ...r,
      included: true,
    }));

    const first = await importFestivalLineup(
      { festivalId: rewire.id, rows: rewireRows },
      { db, enqueueSync: false },
    );
    const second = await importFestivalLineup(
      { festivalId: unsound.id, rows: unsoundRows },
      { db, enqueueSync: false },
    );

    expect(first.newArtistsCount).toBe(2);
    expect(second.newArtistsCount).toBe(0);

    const allArtists = await db.artist.findMany();
    expect(allArtists).toHaveLength(2);

    const tim = allArtists.find((a) => a.normalizedName === "tim hecker");
    if (!tim) {
      throw new Error("Expected Tim Hecker artist");
    }

    const detail = await getArtistDetail(testUserId, tim.id, db);
    expect(detail?.festivals).toHaveLength(2);
    expect(detail?.festivals.map((f) => f.festivalSlug)).toEqual(["rewire-2027", "unsound-2026"]);
  });

  it("links N:M collaborations without duplicating artists and supports dual ratings", async () => {
    const rewire = await createFestival({ name: "Rewire", year: 2027 }, testUserId, db);
    const rows = parseRawLineup(
      "Mabe Fratti & Bill Orcutt | Sábado 10 | Korzo\nMabe Fratti (solo) | Domingo 11 | Amare",
    ).map((r) => ({ ...r, included: true }));

    await importFestivalLineup({ festivalId: rewire.id, rows }, { db, enqueueSync: false });

    const artists = await db.artist.findMany();
    expect(artists).toHaveLength(2);

    const mabe = artists.find((a) => a.normalizedName === "mabe fratti");
    if (!mabe) {
      throw new Error("Expected Mabe Fratti artist");
    }

    const ratedMabe = await updateArtistRating(testUserId, { artistId: mabe.id, rating: 5 }, db);
    expect(ratedMabe.rating).toBe(5);

    await updateArtistNotes(
      testUserId,
      { artistId: mabe.id, notes: "Cello eléctrico hipnótico imprescindible" },
      db,
    );

    const entries = await listFestivalEntries(testUserId, rewire.id, {}, db);
    expect(entries).toHaveLength(2);
    const collabEntry = entries.find((e) => e.billingName.includes("Bill Orcutt"));
    const soloEntry = entries.find((e) => !e.billingName.includes("Bill Orcutt"));
    if (!collabEntry || !soloEntry) {
      throw new Error("Expected collaboration and solo entries");
    }
    expect(collabEntry.artists).toHaveLength(2);
    expect(collabEntry.status).toBe("PENDING");
    expect(collabEntry.preRating).toBeNull();

    // Artist ratings do not leak into the performance pre-rating.
    const byArtistNotesButUnrated = await listFestivalEntries(
      testUserId,
      rewire.id,
      { query: "hipnotico", rating: "MUST" },
      db,
    );
    expect(byArtistNotesButUnrated).toHaveLength(0);

    const ratedCollab = await updateEntryPreRating(
      testUserId,
      { entryId: collabEntry.id, preRating: 3 },
      db,
    );
    expect(ratedCollab.preRating).toBe(3);
    expect(ratedCollab.status).toBe("RATED");

    await updateEntryPreRating(testUserId, { entryId: soloEntry.id, preRating: 5 }, db);

    const byNotes = await listFestivalEntries(
      testUserId,
      rewire.id,
      { query: "hipnotico", rating: "MUST" },
      db,
    );
    expect(byNotes).toHaveLength(1);
    expect(byNotes[0]?.id).toBe(soloEntry.id);

    const updatedEntry = await updateEntrySchedule(
      testUserId,
      {
        entryId: collabEntry.id,
        setTime: "19:30",
        liveRating: 4,
        liveNotes: "Sonido brutal en Korzo",
      },
      db,
      { allowSharedSchedule: true },
    );
    expect(updatedEntry.liveRating).toBe(4);
    expect(updatedEntry.liveNotes).toBe("Sonido brutal en Korzo");

    // Global artist ratings stay independent from the entry-level scores.
    const bill = artists.find((a) => a.normalizedName === "bill orcutt");
    if (!bill) {
      throw new Error("Expected Bill Orcutt artist");
    }
    await updateArtistRating(testUserId, { artistId: bill.id, rating: 5 }, db);

    // Joint release credited to both artists, plus one solo album each.
    const jointAlbum = await db.album.create({
      data: {
        artistId: mabe.id,
        mbid: "rg-joint",
        title: "Será que ahora podremos entendernos",
        releaseYear: 2021,
        artistCredit: "Mabe Fratti & Bill Orcutt",
        creditedArtistMbids: JSON.stringify([mabe.id, bill.id]),
      },
    });
    const mabeSolo = await db.album.create({
      data: {
        artistId: mabe.id,
        mbid: "rg-mabe",
        title: "En vivo",
        releaseYear: 2020,
        artistCredit: "Mabe Fratti",
      },
    });
    const billSolo = await db.album.create({
      data: {
        artistId: bill.id,
        mbid: "rg-bill",
        title: "Music for Four Guitars",
        releaseYear: 2022,
        artistCredit: "Bill Orcutt",
      },
    });

    const detail = await getEntryDetail(testUserId, collabEntry.id, db);
    expect(detail?.jointAlbums.map((album) => album.id)).toEqual([jointAlbum.id]);
    expect(
      detail?.individualShelves
        .find((shelf) => shelf.artistId === mabe.id)
        ?.albums.map((a) => a.id),
    ).toEqual([mabeSolo.id]);
    expect(
      detail?.individualShelves
        .find((shelf) => shelf.artistId === bill.id)
        ?.albums.map((a) => a.id),
    ).toEqual([billSolo.id]);
    expect(detail?.artists.find((artist) => artist.id === mabe.id)?.rating).toBe(5);
    expect(detail?.artists.find((artist) => artist.id === bill.id)?.rating).toBe(5);

    // Admin re-linking preserves the existing user entry state (pre + live review).
    await updateEntryArtists(
      {
        entryId: collabEntry.id,
        billingName: "Mabe Fratti",
        subtitle: null,
        artistNames: ["Mabe Fratti"],
      },
      { db, enqueueSync: false },
    );
    const splitState = await db.userEntryState.findUnique({
      where: { userId_entryId: { userId: testUserId, entryId: collabEntry.id } },
      select: { preRating: true, liveRating: true, liveNotes: true },
    });
    expect(splitState).toMatchObject({
      preRating: 3,
      liveRating: 4,
      liveNotes: "Sonido brutal en Korzo",
    });
    const splitDetail = await getEntryDetail(testUserId, collabEntry.id, db);
    expect(splitDetail?.artists.map((artist) => artist.name)).toEqual(["Mabe Fratti"]);

    // Re-joining adds a brand new artist without touching the saved state.
    await updateEntryArtists(
      {
        entryId: collabEntry.id,
        billingName: "Mabe Fratti & Bill Orcutt & Kali Malone",
        subtitle: "Conjunto",
        artistNames: ["Mabe Fratti", "Bill Orcutt", "Kali Malone"],
      },
      { db, enqueueSync: false },
    );
    const rejoinedState = await db.userEntryState.findUnique({
      where: { userId_entryId: { userId: testUserId, entryId: collabEntry.id } },
      select: { preRating: true, liveRating: true },
    });
    expect(rejoinedState).toMatchObject({ preRating: 3, liveRating: 4 });
    const rejoinedDetail = await getEntryDetail(testUserId, collabEntry.id, db);
    expect(rejoinedDetail?.artists.map((artist) => artist.name)).toEqual([
      "Mabe Fratti",
      "Bill Orcutt",
      "Kali Malone",
    ]);
  });

  it("builds bounded home entry queue and recently-rated lists honoring entry statuses", async () => {
    const rewire = await createFestival({ name: "Rewire", year: 2027 }, testUserId, db);
    const rows = Array.from({ length: 28 }, (_, i) => `A${i + 1}`).map((name) => ({
      billingName: name,
      artistNames: [name],
      subtitle: null,
      day: null,
      stage: null,
      setTime: null,
      included: true,
    }));
    await importFestivalLineup({ festivalId: rewire.id, rows }, { db, enqueueSync: false });

    const entries = await listFestivalEntries(testUserId, rewire.id, {}, db);
    const entryOf = (name: string) => {
      const entry = entries.find((item) => item.billingName === name);
      if (!entry) throw new Error(`Expected entry ${name}`);
      return entry;
    };

    await updateEntryStatus(testUserId, { entryId: entryOf("A1").id, status: "LISTENING" }, db);
    await updateEntryPreRating(testUserId, { entryId: entryOf("A2").id, preRating: 5 }, db);
    await updateEntryPreRating(testUserId, { entryId: entryOf("A3").id, preRating: 1 }, db);

    const home = await listHomeEntries(testUserId, db);

    // Queue capped at 24 while queueTotal reports all 26 LISTENING + PENDING entries
    expect(home.queue).toHaveLength(24);
    expect(home.queueTotal).toBe(26);
    expect(home.queue[0]?.billingName).toBe("A1");
    expect(home.queue[0]?.status).toBe("LISTENING");
    expect(home.queue.slice(1).every((entry) => entry.status === "PENDING")).toBe(true);
    expect(home.queue.some((entry) => entry.billingName === "A2")).toBe(false);
    expect(home.queue.some((entry) => entry.billingName === "A3")).toBe(false);

    // Recently rated includes both rated entries (A2=5 and A3=1)
    expect(home.recentlyRated).toHaveLength(2);
    expect(home.recentlyRated.map((item) => item.billingName)).toContain("A2");
    expect(home.recentlyRated.map((item) => item.billingName)).toContain("A3");

    const editionHome = await listEditionHomeEntries(testUserId, rewire.id, db);
    expect(editionHome.queue).toHaveLength(24);
    expect(editionHome.queueTotal).toBe(26);
    expect(editionHome.queue[0]?.billingName).toBe("A1");
    expect(editionHome.queue[0]?.festivalSlug).toBe("rewire-2027");
    expect(editionHome.recentlyRated).toHaveLength(2);
  });

  it("pins albums to top of discography shelf and preserves rating/notes on disambiguation", async () => {
    const rewire = await createFestival({ name: "Rewire", year: 2027 }, testUserId, db);
    await importFestivalLineup(
      {
        festivalId: rewire.id,
        rows: [
          {
            billingName: "Helen",
            artistNames: ["Helen"],
            subtitle: null,
            day: "Domingo 11",
            stage: "PAARD",
            setTime: null,
            included: true,
          },
        ],
      },
      { db, enqueueSync: false },
    );

    const helen = await db.artist.findFirstOrThrow({ where: { normalizedName: "helen" } });
    await updateArtistRating(testUserId, { artistId: helen.id, rating: 5 }, db);
    await updateArtistNotes(
      testUserId,
      { artistId: helen.id, notes: "Proyecto de Liz Harris" },
      db,
    );

    const olderAlbum = await db.album.create({
      data: {
        artistId: helen.id,
        mbid: "rg-old",
        title: "The Original Faces",
        releaseYear: 2015,
        releaseType: "ALBUM",
      },
    });
    await db.album.create({
      data: {
        artistId: helen.id,
        mbid: "rg-new",
        title: "Wrong Artist Album",
        releaseYear: 2024,
        releaseType: "ALBUM",
      },
    });

    await updateAlbumPin(testUserId, { albumId: olderAlbum.id, isPinned: true }, db);

    const beforeDisambig = await getArtistDetail(testUserId, helen.id, db);
    expect(beforeDisambig?.albums[0]?.id).toBe(olderAlbum.id);
    expect(beforeDisambig?.albums[0]?.isPinned).toBe(true);

    const newMbid = "11111111-1111-4111-8111-111111111111";
    const updated = await disambiguateArtist(
      { artistId: helen.id, mbid: newMbid, country: "US" },
      { db, enqueueSync: false },
    );

    expect(updated.mbid).toBe(newMbid);
    expect(updated.country).toBe("US");
    expect(updated.syncStatus).toBe("PENDING");

    // User's global rating and notes remain preserved
    const afterDisambig = await getArtistDetail(testUserId, helen.id, db);
    expect(afterDisambig?.rating).toBe(5);
    expect(afterDisambig?.notes).toBe("Proyecto de Liz Harris");

    const remainingAlbums = await db.album.findMany({ where: { artistId: helen.id } });
    expect(remainingAlbums).toHaveLength(1);
    expect(remainingAlbums[0]?.id).toBe(olderAlbum.id);

    const other = await db.artist.create({
      data: { name: "Other Helen", normalizedName: "other helen" },
    });
    await expect(
      disambiguateArtist(
        { artistId: other.id, mbid: newMbid, country: "GB" },
        { db, enqueueSync: false },
      ),
    ).rejects.toBeInstanceOf(DomainError);

    await expect(
      importFestivalLineup(
        {
          festivalId: "non-existent-festival-id",
          rows: [
            {
              billingName: "Test",
              artistNames: ["Test"],
              subtitle: null,
              day: null,
              stage: null,
              setTime: null,
              included: true,
            },
          ],
        },
        { db, enqueueSync: false },
      ),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("merges joint album cover/pin across sibling rows and syncs unpin across all siblings", async () => {
    const festival = await createFestival(
      { name: "Joint Test Fest", year: 2027, location: "Vigo" },
      testUserId,
      db,
    );
    await importFestivalLineup(
      {
        festivalId: festival.id,
        rows: [
          {
            billingName: "Mabe Fratti & Bill Orcutt",
            artistNames: ["Mabe Fratti", "Bill Orcutt"],
            subtitle: null,
            day: "Viernes",
            stage: "Main",
            setTime: "21:00",
            included: true,
          },
        ],
      },
      { db, enqueueSync: false },
    );

    const [entry] = await listFestivalEntries(testUserId, festival.id, {}, db);
    expect(entry).toBeDefined();
    const mabeId = entry?.artists[0]?.artist.id;
    const billId = entry?.artists[1]?.artist.id;
    expect(mabeId).toBeDefined();
    expect(billId).toBeDefined();

    const mabeAlbum = await db.album.create({
      data: {
        artistId: mabeId as string,
        mbid: "rg-shared-joint",
        title: "Shared Joint LP",
        releaseYear: 2025,
        releaseType: "ALBUM",
        coverPath: null,
        artistCredit: "Mabe Fratti & Bill Orcutt",
      },
    });
    const billAlbum = await db.album.create({
      data: {
        artistId: billId as string,
        mbid: "rg-shared-joint",
        title: "Shared Joint LP",
        releaseYear: 2025,
        releaseType: "ALBUM",
        coverPath: "albums/shared.jpg",
        artistCredit: "Mabe Fratti & Bill Orcutt",
      },
    });

    // Pin only on the second artist's sibling row
    await db.userAlbumState.create({
      data: {
        userId: testUserId,
        albumId: billAlbum.id,
        isPinned: true,
      },
    });

    const detailBefore = await getEntryDetail(testUserId, entry?.id as string, db);
    expect(detailBefore?.jointAlbums).toHaveLength(1);
    expect(detailBefore?.jointAlbums[0]).toMatchObject({
      id: mabeAlbum.id,
      coverPath: "albums/shared.jpg",
      isPinned: true,
      artistCredit: "Mabe Fratti & Bill Orcutt",
    });

    // Unpinning on the canonical joint album ID must clear sibling rows too
    await updateAlbumPin(testUserId, { albumId: mabeAlbum.id, isPinned: false }, db);

    const detailAfter = await getEntryDetail(testUserId, entry?.id as string, db);
    expect(detailAfter?.jointAlbums[0]).toMatchObject({
      id: mabeAlbum.id,
      isPinned: false,
    });
  });

  it("excludes private friends, drops legacy DISCARDED pre-ratings in friendReviews, and returns real artist IDs on updateEntryArtists", async () => {
    const festival = await createFestival(
      { name: "Privacy Entry Fest", year: 2027, location: "Porto" },
      testUserId,
      db,
    );
    await importFestivalLineup(
      {
        festivalId: festival.id,
        rows: [
          {
            billingName: "Solo Artist",
            artistNames: ["Solo Artist"],
            subtitle: null,
            day: null,
            stage: null,
            setTime: null,
            included: true,
          },
        ],
      },
      { db, enqueueSync: false },
    );

    const [entry] = await listFestivalEntries(testUserId, festival.id, {}, db);
    const entryId = entry?.id as string;

    const privateFriend = await db.user.create({
      data: {
        username: "private_friend",
        normalizedUsername: "private_friend",
        email: "private@kue.test",
        normalizedEmail: "private@kue.test",
        passwordHash: "hash",
        ratingsVisibility: "PRIVATE",
      },
    });
    const publicFriend = await db.user.create({
      data: {
        username: "public_friend",
        normalizedUsername: "public_friend",
        email: "public@kue.test",
        normalizedEmail: "public@kue.test",
        passwordHash: "hash",
        ratingsVisibility: "FRIENDS",
      },
    });
    for (const friend of [privateFriend, publicFriend]) {
      const pairKey = [testUserId, friend.id].sort().join(":");
      await db.friendship.create({
        data: {
          pairKey,
          requesterId: testUserId,
          addresseeId: friend.id,
          status: "ACCEPTED",
        },
      });
    }

    await db.userEntryState.createMany({
      data: [
        { userId: privateFriend.id, entryId, status: "RATED", preRating: 5, liveRating: 4 },
        { userId: publicFriend.id, entryId, status: "DISCARDED", preRating: 5, liveRating: null },
      ],
    });

    const detail = await getEntryDetail(testUserId, entryId, db);
    expect(detail?.friendReviews).toHaveLength(0);

    const rewired = await updateEntryArtists(
      {
        entryId,
        billingName: "Artist Alpha & Artist Beta",
        subtitle: null,
        artistNames: ["Artist Alpha", "Artist Beta"],
      },
      { db, enqueueSync: false },
    );
    expect(rewired.artistIds).toHaveLength(2);
    expect(rewired.artistIds).not.toContain("artist alpha");
    const dbArtists = await db.artist.findMany({
      where: { id: { in: rewired.artistIds } },
      select: { id: true },
    });
    expect(dbArtists).toHaveLength(2);
  });

  it("locks pre-festival ratings/status/notes for past festivals while allowing post-festival live ratings", async () => {
    const pastFest = await createFestival(
      {
        name: "Past Fest",
        year: 2024,
        location: "Madrid",
        startDate: new Date("2024-06-10T00:00:00.000Z"),
        endDate: new Date("2024-06-12T00:00:00.000Z"),
      },
      testUserId,
      db,
    );
    await importFestivalLineup(
      {
        festivalId: pastFest.id,
        rows: [
          {
            billingName: "Past Headliner",
            artistNames: ["Past Headliner"],
            subtitle: null,
            day: null,
            stage: null,
            setTime: null,
            included: true,
          },
        ],
      },
      { db, enqueueSync: false },
    );

    const [entry] = await listFestivalEntries(testUserId, pastFest.id, {}, db);
    const entryId = entry?.id as string;

    await expect(updateEntryPreRating(testUserId, { entryId, preRating: 4 }, db)).rejects.toThrow();
    await expect(
      updateEntryStatus(testUserId, { entryId, status: "LISTENING" }, db),
    ).rejects.toThrow();
    await expect(
      updateEntryPreNotes(testUserId, { entryId, preNotes: "Too late" }, db),
    ).rejects.toThrow();

    const liveUpdated = await updateEntrySchedule(
      testUserId,
      { entryId, liveRating: 5, liveNotes: "Increíble en directo" },
      db,
    );
    expect(liveUpdated.liveRating).toBe(5);
    expect(liveUpdated.liveNotes).toBe("Increíble en directo");

    const detail = await getEntryDetail(testUserId, entryId, db);
    expect(detail?.isFestivalPast).toBe(true);
    expect(detail?.liveRating).toBe(5);

    // Past editions never populate listening/pending queues on edition or global home.
    const editionHome = await listEditionHomeEntries(testUserId, pastFest.id, db);
    expect(editionHome.queue).toHaveLength(0);
    expect(editionHome.queueTotal).toBe(0);
    expect(editionHome.recentlyRated.map((e) => e.entryId)).toContain(entryId);

    const globalHome = await listHomeEntries(testUserId, db);
    expect(globalHome.queue.some((e) => e.festivalId === pastFest.id)).toBe(false);
    expect(globalHome.queueTotal).toBe(0);
  });

  it("blocks pre/live performance ratings for festivals the user does not follow while still allowing global artist ratings", async () => {
    const fest = await createFestival(
      {
        name: "Other User Fest",
        year: 2027,
        location: "Bilbao",
        startDate: new Date("2027-07-10T00:00:00.000Z"),
        endDate: new Date("2027-07-12T00:00:00.000Z"),
      },
      testUserId,
      db,
    );
    await importFestivalLineup(
      {
        festivalId: fest.id,
        rows: [
          {
            billingName: "Exclusive Act",
            artistNames: ["Exclusive Act"],
            subtitle: null,
            day: null,
            stage: null,
            setTime: null,
            included: true,
          },
        ],
      },
      { db, enqueueSync: false },
    );

    const [entry] = await listFestivalEntries(testUserId, fest.id, {}, db);
    const entryId = entry?.id as string;
    const artistId = entry?.artists[0]?.artist.id as string;

    const outsider = await db.user.create({
      data: {
        username: "outsider_user",
        normalizedUsername: "outsider_user",
        email: "outsider@kue.test",
        normalizedEmail: "outsider@kue.test",
        passwordHash: "hash",
      },
    });

    const detailBefore = await getEntryDetail(outsider.id, entryId, db);
    expect(detailBefore?.isInMyFestivals).toBe(false);

    await expect(
      updateEntryPreRating(outsider.id, { entryId, preRating: 4 }, db),
    ).rejects.toThrow();
    await expect(
      updateEntryStatus(outsider.id, { entryId, status: "LISTENING" }, db),
    ).rejects.toThrow();
    await expect(
      updateEntryPreNotes(outsider.id, { entryId, preNotes: "Nope" }, db),
    ).rejects.toThrow();
    await expect(
      updateEntrySchedule(outsider.id, { entryId, liveRating: 5, liveNotes: "Nope" }, db, {
        allowSharedSchedule: false,
      }),
    ).rejects.toThrow();
    await expect(
      updateEntrySchedule(outsider.id, { entryId, setTime: "20:00", liveRating: 5 }, db, {
        allowSharedSchedule: true,
      }),
    ).rejects.toThrow();
    expect((await db.festivalEntry.findUnique({ where: { id: entryId } }))?.setTime).toBeNull();

    const sharedOnly = await updateEntrySchedule(outsider.id, { entryId, setTime: "20:00" }, db, {
      allowSharedSchedule: true,
    });
    expect(sharedOnly.setTime).toBe("20:00");
    expect(sharedOnly.liveRating).toBeNull();

    // Global artist rating still works without following the festival.
    const artistRated = await updateArtistRating(outsider.id, { artistId, rating: 5 }, db);
    expect(artistRated.rating).toBe(5);

    // After adding the festival edition, pre and live ratings work.
    await db.userFestivalEdition.create({
      data: { userId: outsider.id, editionId: fest.id },
    });
    const detailAfter = await getEntryDetail(outsider.id, entryId, db);
    expect(detailAfter?.isInMyFestivals).toBe(true);

    const preRated = await updateEntryPreRating(outsider.id, { entryId, preRating: 4 }, db);
    expect(preRated.preRating).toBe(4);
    const liveRated = await updateEntrySchedule(outsider.id, { entryId, liveRating: 5 }, db, {
      allowSharedSchedule: false,
    });
    expect(liveRated.liveRating).toBe(5);
  });
});
