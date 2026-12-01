import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { parseFestivalSocialLinks } from "@/domain/schemas";
import { PrismaClient } from "@/generated/prisma/client";
import {
  createFestivalBrand,
  createFestivalEdition,
  deleteFestivalEdition,
  listAllCatalogFestivals,
  listUserEditions,
  removeFestivalLogo,
  uploadFestivalLogo,
} from "@/server/services/festivals";
import { importFestivalLineup } from "@/server/services/importer";
import { adminCreateUser, adminSetUserActive } from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-fest-brand-flow-db-"));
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

describe("integration: standalone festival brand creation & edition inheritance", () => {
  it("creates a festival with only name + city, inherits city onto editions with dates/year/link/interval, and preserves brand when editions are deleted", async () => {
    const admin = await adminCreateUser(
      {
        username: "admin_brand",
        email: "admin@kue.test",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    const regularUser = await adminCreateUser(
      {
        username: "user_brand",
        email: "user@kue.test",
        password: "Password123!",
        role: "USER",
      },
      db,
    );
    const suspendedAdmin = await adminCreateUser(
      {
        username: "suspended_brand",
        email: "suspended@kue.test",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    await adminSetUserActive(admin.id, { userId: suspendedAdmin.id, isActive: false }, db);

    await expect(
      createFestivalBrand({ name: "Unauthorized Fest", location: "Vigo" }, regularUser.id, db),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createFestivalBrand({ name: "Suspended Fest", location: "Vigo" }, suspendedAdmin.id, db),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const brand = await createFestivalBrand(
      {
        name: "Rewire",
        location: "La Haya",
        locationProvince: "Gemeente Den Haag",
        locationRegion: "Holanda Meridional",
        locationCountry: "Países Bajos",
        locationCountryCode: "NL",
        locationLatitude: 52.07667,
        locationLongitude: 4.29861,
        locationPlaceId: "2747373",
        socialLinks: [
          { type: "WEBSITE", url: "https://www.rewirefestival.nl" },
          { type: "INSTAGRAM", url: "https://www.instagram.com/rewirefestival" },
          { type: "BLUESKY", url: "https://bsky.app/profile/rewirefestival.nl" },
          { type: "INSTAGRAM", url: "https://www.instagram.com/rewirefestival" },
        ],
      },
      admin.id,
      db,
    );

    expect(brand.slug).toBe("rewire");
    expect(brand.location).toBe("La Haya");
    expect(brand.locationCountryCode).toBe("NL");
    expect(parseFestivalSocialLinks(brand.socialLinks)).toEqual([
      { type: "WEBSITE", url: "https://www.rewirefestival.nl" },
      { type: "INSTAGRAM", url: "https://www.instagram.com/rewirefestival" },
      { type: "BLUESKY", url: "https://bsky.app/profile/rewirefestival.nl" },
    ]);

    // Upload and remove optional festival logo (preserving transparency, rejecting non-images & non-admins)
    const mediaDir = path.join(tempDir, "media");
    const pngLogo = await sharp({
      create: {
        width: 120,
        height: 60,
        channels: 4,
        background: { r: 200, g: 255, b: 0, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      uploadFestivalLogo(brand.id, pngLogo, regularUser.id, { db, mediaDir }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      uploadFestivalLogo(brand.id, Buffer.from("<svg><script>alert(1)</script></svg>"), admin.id, {
        db,
        mediaDir,
      }),
    ).rejects.toBeInstanceOf(DomainError);

    const uploadedLogo = await uploadFestivalLogo(brand.id, pngLogo, admin.id, { db, mediaDir });
    expect(uploadedLogo.logoPath).toMatch(/^festivals\/fest_.*\.webp$/);

    const brandWithLogo = await db.festival.findUniqueOrThrow({ where: { id: brand.id } });
    expect(brandWithLogo.logoPath).toBe(uploadedLogo.logoPath);

    await removeFestivalLogo(brand.id, admin.id, { db, mediaDir });
    const brandAfterLogoRemove = await db.festival.findUniqueOrThrow({ where: { id: brand.id } });
    expect(brandAfterLogoRemove.logoPath).toBeNull();
    expect(await listUserEditions(admin.id, db)).toHaveLength(0);

    const catalogBeforeEdition = await listAllCatalogFestivals(admin.id, db);
    expect(catalogBeforeEdition).toHaveLength(1);
    expect(catalogBeforeEdition[0]?.editions).toHaveLength(0);

    // Duplicate festival brand name is rejected cleanly
    await expect(
      createFestivalBrand({ name: "  rewire  ", location: "Rotterdam" }, admin.id, db),
    ).rejects.toBeInstanceOf(DomainError);

    // Create 2027 edition with dates, year, lineup URL, and sync interval (city is inherited)
    const edition2027 = await createFestivalEdition(
      {
        festivalId: brand.id,
        year: 2027,
        startDate: new Date("2027-04-08T00:00:00.000Z"),
        endDate: new Date("2027-04-11T00:00:00.000Z"),
        lineupSourceUrl: "https://www.rewirefestival.nl/lineup",
        autoSyncEnabled: true,
        syncIntervalHours: 12,
      },
      admin.id,
      db,
    );

    expect(edition2027.location).toBe("La Haya");
    expect(edition2027.locationCountryCode).toBe("NL");
    expect(edition2027.locationPlaceId).toBe("2747373");
    expect(edition2027.startDate?.toISOString().slice(0, 10)).toBe("2027-04-08");
    expect(edition2027.endDate?.toISOString().slice(0, 10)).toBe("2027-04-11");
    expect(edition2027.lineupSourceUrl).toBe("https://www.rewirefestival.nl/lineup");
    expect(edition2027.autoSyncEnabled).toBe(true);
    expect(edition2027.syncIntervalHours).toBe(12);
    expect((await listUserEditions(admin.id, db)).map((e) => e.id)).toEqual([edition2027.id]);

    // Bulk lineup import across multiple batches (>100 entries) including multi-artist collaborations
    const bulkRows = [
      {
        billingName: "Mabe Fratti & Bill Orcutt",
        artistNames: ["Mabe Fratti", "Bill Orcutt"],
        subtitle: "Special collab",
        day: "Sábado",
        stage: "Korzo",
        setTime: "21:00",
        included: true,
      },
      ...Array.from({ length: 115 }, (_, idx) => ({
        billingName: `Artist Bulk ${idx + 1}`,
        artistNames: [`Artist Bulk ${idx + 1}`],
        subtitle: null,
        day: null,
        stage: null,
        setTime: null,
        included: true,
      })),
    ];
    const importRes = await importFestivalLineup(
      { festivalId: edition2027.id, rows: bulkRows },
      { db, enqueueSync: false, suppressNotifications: true },
    );
    expect(importRes.createdEntriesCount).toBe(116);
    expect(importRes.linkedArtistsCount).toBe(117);
    expect(importRes.newArtistsCount).toBe(117);

    // Deleting the edition leaves the parent Festival brand intact in the catalog
    await deleteFestivalEdition(edition2027.id, db);
    const catalogAfterDelete = await listAllCatalogFestivals(admin.id, db);
    expect(catalogAfterDelete).toHaveLength(1);
    expect(catalogAfterDelete[0]?.id).toBe(brand.id);
    expect(catalogAfterDelete[0]?.editions).toHaveLength(0);
  });
});
