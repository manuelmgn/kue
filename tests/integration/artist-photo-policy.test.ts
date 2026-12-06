import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@/domain/errors";
import { PrismaClient } from "@/generated/prisma/client";
import { resolveArtistMedia } from "@/server/clients/artist-photo";
import { searchMusicBrainzArtists } from "@/server/clients/musicbrainz";
import { fetchWikipediaBio } from "@/server/clients/wikipedia";
import {
  forceArtistPhotoSearch,
  removeArtistPhoto,
  uploadArtistPhoto,
} from "@/server/services/artists";
import { requeueDueArtistPhotos, SyncQueue } from "@/server/sync/queue";
import { syncArtist } from "@/server/sync/sync-artist";

vi.mock("@/server/clients/artist-photo", () => ({
  resolveArtistMedia: vi.fn(),
  resolveAlbumCoverCandidates: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/clients/musicbrainz", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/clients/musicbrainz")>()),
  searchMusicBrainzArtists: vi.fn(),
  fetchMusicBrainzReleaseGroups: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/clients/wikipedia", () => ({
  fetchWikipediaBio: vi.fn().mockResolvedValue(null),
}));

let tempDir = "";
let mediaDir = "";
let db: PrismaClient;
let seq = 0;

const resolveMock = vi.mocked(resolveArtistMedia);
const wikiMock = vi.mocked(fetchWikipediaBio);

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-photo-policy-"));
  mediaDir = path.join(tempDir, "media");
  const dbUrl = `file:${path.join(tempDir, "test.db")}`;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });
  db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(searchMusicBrainzArtists).mockResolvedValue([]);
  resolveMock.mockResolvedValue({ deezerId: null, bio: null, photoCandidates: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(tempDir, { recursive: true, force: true });
});

async function createArtist(data: Record<string, unknown> = {}) {
  seq += 1;
  return db.artist.create({
    data: { name: `Act ${seq}`, normalizedName: `act ${seq}`, ...data },
  });
}

async function pngBuffer(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 40, b: 90 } },
  })
    .png()
    .toBuffer();
}

describe("integration: artist photo retry policy and admin photos", () => {
  it("retries a missing photo next day, then only once a month", async () => {
    const artist = await createArtist();
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(new Date("2027-03-10T15:00:00.000Z"));
    await syncArtist(artist.id, { db, mediaDir });
    let row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.syncStatus).toBe("SYNCED");
    expect(row.photoFailures).toBe(1);
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2027-03-11T00:00:00.000Z");

    const queue = new SyncQueue({ disabled: true });
    // Not due yet the same day: nothing is re-queued.
    await requeueDueArtistPhotos(db, queue, new Date("2027-03-10T23:59:00.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "SYNCED",
    );
    // Due during the first hour of the next day.
    await requeueDueArtistPhotos(db, queue, new Date("2027-03-11T00:30:00.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "PENDING",
    );

    vi.setSystemTime(new Date("2027-03-11T00:30:00.000Z"));
    await syncArtist(artist.id, { db, mediaDir });
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.photoFailures).toBe(2);
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2027-04-01T00:00:00.000Z");

    // Second failure postpones to next month: not due on the following days.
    await db.artist.update({ where: { id: artist.id }, data: { syncStatus: "SYNCED" } });
    await requeueDueArtistPhotos(db, queue, new Date("2027-03-25T00:30:00.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "SYNCED",
    );

    vi.setSystemTime(new Date("2027-04-01T00:10:00.000Z"));
    await syncArtist(artist.id, { db, mediaDir });
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.photoFailures).toBe(3);
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2027-05-01T00:00:00.000Z");
  });

  it("schedules a 1-year refresh when a photo is found and skips updates until 1 year later", async () => {
    const artist = await createArtist({
      photoFailures: 2,
      photoNextAttemptAt: new Date("2027-04-01T00:00:00.000Z"),
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-04-01T10:00:00.000Z"));

    const png = await pngBuffer();
    resolveMock.mockResolvedValue({
      deezerId: "42",
      bio: "Bio",
      photoCandidates: ["https://images.example.com/photo.png"],
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } }),
      );

    try {
      await syncArtist(artist.id, { db, mediaDir });
    } finally {
      fetchSpy.mockRestore();
    }

    let row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    const initialPath = row.imagePath;
    expect(initialPath).toMatch(/^artists\/.+\.(webp|png)$/);
    expect(row.imageLocked).toBe(false);
    expect(row.photoFailures).toBe(0);
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2028-04-01T10:00:00.000Z");
    expect(row.bio).toBe("Bio");

    // Before 1 year elapses: neither cron nor normal sync attempts to update the photo.
    const queue = new SyncQueue({ disabled: true });
    vi.setSystemTime(new Date("2028-03-31T23:59:59.000Z"));
    await requeueDueArtistPhotos(db, queue, new Date("2028-03-31T23:59:59.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "SYNCED",
    );
    resolveMock.mockClear();
    await syncArtist(artist.id, { db, mediaDir });
    expect(resolveMock).not.toHaveBeenCalled();

    // Once 1 year has elapsed: cron re-queues and syncArtist attempts to update the photo.
    vi.setSystemTime(new Date("2028-04-01T10:00:00.000Z"));
    await requeueDueArtistPhotos(db, queue, new Date("2028-04-01T10:00:00.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "PENDING",
    );

    // Even if the refresh search finds nothing, the existing photo is kept and postponed 1 more year.
    resolveMock.mockResolvedValue({ deezerId: null, bio: null, photoCandidates: [] });
    await syncArtist(artist.id, { db, mediaDir });
    expect(resolveMock).toHaveBeenCalledTimes(1);
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imagePath).toBe(initialPath);
    expect(row.photoFailures).toBe(0);
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2029-04-01T10:00:00.000Z");
  });

  it("never searches a photo for admin-uploaded artists unless forced", async () => {
    const artist = await createArtist();
    const { imagePath } = await uploadArtistPhoto(artist.id, await pngBuffer(), { db, mediaDir });
    expect(imagePath).toMatch(/^artists\/.+\.webp$/);

    let row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imageLocked).toBe(true);
    expect(row.imagePath).toBe(imagePath);

    await syncArtist(artist.id, { db, mediaDir });
    expect(resolveMock).not.toHaveBeenCalled();
    expect(wikiMock).toHaveBeenCalledTimes(1); // bio only
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imagePath).toBe(imagePath);
    expect(row.photoFailures).toBe(0);

    // Scheduled pass ignores locked artists even after 1+ year.
    await db.artist.update({
      where: { id: artist.id },
      data: { syncStatus: "SYNCED", syncedAt: new Date("2025-01-01T00:00:00.000Z") },
    });
    await requeueDueArtistPhotos(
      db,
      new SyncQueue({ disabled: true }),
      new Date("2027-06-01T00:00:00.000Z"),
    );
    expect((await db.artist.findUniqueOrThrow({ where: { id: artist.id } })).syncStatus).toBe(
      "SYNCED",
    );

    // Admin forces: unlocks, resets the schedule and enqueues a forced job.
    const jobs: Array<{ id: string; forcePhoto: boolean }> = [];
    const queue = new SyncQueue({
      minIntervalMs: 0,
      processor: async (id, jobOptions) => {
        jobs.push({ id, forcePhoto: jobOptions?.forcePhoto === true });
      },
    });
    await forceArtistPhotoSearch(artist.id, { db, queue });
    await queue.waitUntilIdle();
    expect(jobs).toEqual([{ id: artist.id, forcePhoto: true }]);
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imageLocked).toBe(false);
    expect(row.syncStatus).toBe("PENDING");

    // A forced sync does search even though a photo exists, and keeps it when nothing is found.
    await syncArtist(artist.id, { db, mediaDir, forcePhoto: true });
    expect(resolveMock).toHaveBeenCalledTimes(1);
    row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imagePath).toBe(imagePath);
    expect(row.photoFailures).toBe(0);
  });

  it("does not re-search photos that already exist on normal syncs before 1 year", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-06-01T12:00:00.000Z"));
    const artist = await createArtist({ imagePath: "artists/existing-abc.webp" });
    await syncArtist(artist.id, { db, mediaDir });
    expect(resolveMock).not.toHaveBeenCalled();

    const row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.photoNextAttemptAt?.toISOString()).toBe("2028-06-01T12:00:00.000Z");
  });

  it("refreshes legacy artists with an existing photo only after 1 year since syncedAt", async () => {
    const queue = new SyncQueue({ disabled: true });
    const recentLegacy = await createArtist({
      imagePath: "artists/recent.webp",
      syncStatus: "SYNCED",
      syncedAt: new Date("2027-01-01T00:00:00.000Z"),
      photoNextAttemptAt: null,
    });
    const oldLegacy = await createArtist({
      imagePath: "artists/old.webp",
      syncStatus: "SYNCED",
      syncedAt: new Date("2026-01-01T00:00:00.000Z"),
      photoNextAttemptAt: null,
    });

    await requeueDueArtistPhotos(db, queue, new Date("2027-06-01T00:00:00.000Z"));
    expect((await db.artist.findUniqueOrThrow({ where: { id: recentLegacy.id } })).syncStatus).toBe(
      "SYNCED",
    );
    expect((await db.artist.findUniqueOrThrow({ where: { id: oldLegacy.id } })).syncStatus).toBe(
      "PENDING",
    );
  });

  it("removes a photo, unlocks the artist and queues a new automatic search", async () => {
    const artist = await createArtist();
    await uploadArtistPhoto(artist.id, await pngBuffer(), { db, mediaDir });

    await removeArtistPhoto(artist.id, { db, mediaDir, enqueueSync: false });
    const row = await db.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(row.imagePath).toBeNull();
    expect(row.imageLocked).toBe(false);
    expect(row.syncStatus).toBe("PENDING");
  });

  it("rejects invalid uploads", async () => {
    const artist = await createArtist();
    await expect(
      uploadArtistPhoto(artist.id, Buffer.from("not an image at all, just text"), {
        db,
        mediaDir,
      }),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      uploadArtistPhoto("missing-id", await pngBuffer(), { db, mediaDir }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
