import { createHash } from "node:crypto";
import {
  normalizeFestivalName,
  slugifyFestival,
  slugifyFestivalBrand,
} from "@/domain/artist-matching";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { isEditionPast } from "@/domain/festival-dates";
import { normalizeLegacyEntryState } from "@/domain/rating";
import {
  type ArtistStatus,
  type CreateFestivalBrandInput,
  type CreateFestivalEditionInput,
  type CreateFestivalInput,
  createFestivalBrandSchema,
  createFestivalEditionSchema,
  createFestivalSchema,
  type FestivalSocialLink,
  type UpdateFestivalBrandInput,
  type UpdateFestivalEditionInput,
  type UpdateFestivalInput,
  updateFestivalBrandSchema,
  updateFestivalEditionSchema,
  updateFestivalSchema,
} from "@/domain/schemas";
import {
  type Festival,
  type FestivalEdition,
  Prisma,
  type PrismaClient,
  type SyncStatus,
} from "@/generated/prisma/client";
import {
  CATALOG_CACHE_TAG,
  editionCacheTag,
  invalidateCatalogCache,
  invalidateUserEditionsCache,
  isRuntimeCacheEnabled,
  runtimeCacheGet,
  scheduleRuntimeCacheSet,
  userEditionsCacheTag,
  userLineupCacheTag,
} from "@/server/cache/runtime-cache";
import { validateLineupSourceUrl } from "@/server/clients/lineup-source";
import { getDb } from "@/server/db";
import { deleteMediaFile, processAndSaveFestivalLogo } from "@/server/media-storage";
import {
  notifyFestivalMetadataUpdated,
  notifyFriendsJoinedFestival,
} from "@/server/services/notifications";

const CATALOG_CACHE_TTL_S = 120;
const SHARED_CATALOG_CACHE_KEY = "catalog:festivals:v1";

const festivalBrandSelect = {
  id: true,
  slug: true,
  name: true,
  logoPath: true,
  socialLinks: true,
} as const;

const editionSummarySelect = {
  id: true,
  festivalId: true,
  slug: true,
  year: true,
  location: true,
  locationProvince: true,
  locationRegion: true,
  locationCountry: true,
  locationCountryCode: true,
  locationLatitude: true,
  locationLongitude: true,
  locationPlaceId: true,
  startDate: true,
  endDate: true,
  lineupSourceUrl: true,
} as const;

function reviveDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

function serializeSocialLinks(links: ReadonlyArray<FestivalSocialLink>): string {
  const seen = new Set<string>();
  const deduped: FestivalSocialLink[] = [];
  for (const link of links) {
    const key = `${link.type}::${link.url.trim()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push({ type: link.type, url: link.url.trim() });
    }
  }
  return JSON.stringify(deduped);
}

export interface EditionWithFestival extends FestivalEdition {
  festival: Pick<Festival, "id" | "slug" | "name" | "logoPath" | "socialLinks">;
}

export interface EditionWithFestivalAndCount extends EditionWithFestival {
  _count: { entries: number };
}

export type EditionSummaryWithFestival = Pick<
  FestivalEdition,
  | "id"
  | "festivalId"
  | "slug"
  | "year"
  | "location"
  | "locationProvince"
  | "locationRegion"
  | "locationCountry"
  | "locationCountryCode"
  | "locationLatitude"
  | "locationLongitude"
  | "locationPlaceId"
  | "startDate"
  | "endDate"
  | "lineupSourceUrl"
> & {
  festival: Pick<Festival, "id" | "slug" | "name" | "logoPath" | "socialLinks">;
};

export interface EditionSummaryWithFestivalAndCount extends EditionSummaryWithFestival {
  _count: { entries: number };
}

export async function listUserEditions(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestival[]> {
  return db.festivalEdition.findMany({
    where: {
      followers: { some: { userId } },
    },
    include: {
      festival: { select: festivalBrandSelect },
    },
    orderBy: [{ year: "desc" }, { createdAt: "desc" }, { festival: { name: "asc" } }],
  });
}

interface UserEditionWithCountRow {
  id: string;
  festival_id: string;
  slug: string;
  year: number;
  location: string | null;
  location_province: string | null;
  location_region: string | null;
  location_country: string | null;
  location_country_code: string | null;
  location_latitude: number | null;
  location_longitude: number | null;
  location_place_id: string | null;
  start_date: Date | string | null;
  end_date: Date | string | null;
  lineup_source_url: string | null;
  festival_slug: string;
  festival_name: string;
  festival_logo_path: string | null;
  festival_social_links: string;
  entries_count: number | bigint;
}

export async function listUserEditionsWithCounts(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<EditionSummaryWithFestivalAndCount[]> {
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `user:${userId}:editions:v1`;
  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<EditionSummaryWithFestivalAndCount[]>(cacheKey);
    if (cached) {
      return cached.map((ed) => ({
        ...ed,
        startDate: reviveDate(ed.startDate),
        endDate: reviveDate(ed.endDate),
      }));
    }
  }

  // Single ANSI SQL query reads trigger-maintained entriesCount directly (zero GROUP BY scan).
  const rows = await db.$queryRaw<UserEditionWithCountRow[]>`
    SELECT
      ed."id" AS id,
      ed."festivalId" AS festival_id,
      ed."slug" AS slug,
      ed."year" AS year,
      ed."location" AS location,
      ed."locationProvince" AS location_province,
      ed."locationRegion" AS location_region,
      ed."locationCountry" AS location_country,
      ed."locationCountryCode" AS location_country_code,
      ed."locationLatitude" AS location_latitude,
      ed."locationLongitude" AS location_longitude,
      ed."locationPlaceId" AS location_place_id,
      ed."startDate" AS start_date,
      ed."endDate" AS end_date,
      ed."lineupSourceUrl" AS lineup_source_url,
      f."slug" AS festival_slug,
      f."name" AS festival_name,
      f."logoPath" AS festival_logo_path,
      f."socialLinks" AS festival_social_links,
      ed."entriesCount" AS entries_count
    FROM "UserFestivalEdition" ufe
    INNER JOIN "FestivalEdition" ed ON ed."id" = ufe."editionId"
    INNER JOIN "Festival" f ON f."id" = ed."festivalId"
    WHERE ufe."userId" = ${userId}
    ORDER BY ed."year" DESC, ed."createdAt" DESC, f."name" ASC
  `;

  const result = rows.map((row) => ({
    id: row.id,
    festivalId: row.festival_id,
    slug: row.slug,
    year: Number(row.year),
    location: row.location,
    locationProvince: row.location_province,
    locationRegion: row.location_region,
    locationCountry: row.location_country,
    locationCountryCode: row.location_country_code,
    locationLatitude: row.location_latitude !== null ? Number(row.location_latitude) : null,
    locationLongitude: row.location_longitude !== null ? Number(row.location_longitude) : null,
    locationPlaceId: row.location_place_id,
    startDate: reviveDate(row.start_date),
    endDate: reviveDate(row.end_date),
    lineupSourceUrl: row.lineup_source_url,
    festival: {
      id: row.festival_id,
      slug: row.festival_slug,
      name: row.festival_name,
      logoPath: row.festival_logo_path,
      socialLinks: row.festival_social_links,
    },
    _count: { entries: Number(row.entries_count) },
  }));

  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(cacheKey, result, {
      ttl: CATALOG_CACHE_TTL_S,
      tags: [CATALOG_CACHE_TAG, userEditionsCacheTag(userId)],
      name: "user-editions-with-counts",
    });
  }
  return result;
}

interface SharedCatalogEditionRow {
  id: string;
  festival_id: string;
  slug: string;
  year: number;
  location: string | null;
  location_province: string | null;
  location_region: string | null;
  location_country: string | null;
  location_country_code: string | null;
  location_latitude: number | null;
  location_longitude: number | null;
  location_place_id: string | null;
  start_date: Date | string | null;
  end_date: Date | string | null;
  lineup_source_url: string | null;
  entries_count: number | bigint;
  followers_count: number | bigint;
}

async function querySharedCatalogFestivals(db: PrismaClient) {
  // Run festivals and aggregated editions in 1 parallel roundtrip instead of Prisma's
  // sequential nested relations + per-row _count subqueries.
  const [festivals, editionRows] = await Promise.all([
    db.festival.findMany({
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        location: true,
        locationProvince: true,
        locationRegion: true,
        locationCountry: true,
        locationCountryCode: true,
        locationLatitude: true,
        locationLongitude: true,
        locationPlaceId: true,
        logoPath: true,
        socialLinks: true,
      },
    }),
    db.$queryRaw<SharedCatalogEditionRow[]>`
      SELECT
        ed."id" AS id,
        ed."festivalId" AS festival_id,
        ed."slug" AS slug,
        ed."year" AS year,
        ed."location" AS location,
        ed."locationProvince" AS location_province,
        ed."locationRegion" AS location_region,
        ed."locationCountry" AS location_country,
        ed."locationCountryCode" AS location_country_code,
        ed."locationLatitude" AS location_latitude,
        ed."locationLongitude" AS location_longitude,
        ed."locationPlaceId" AS location_place_id,
        ed."startDate" AS start_date,
        ed."endDate" AS end_date,
        ed."lineupSourceUrl" AS lineup_source_url,
        ed."entriesCount" AS entries_count,
        ed."followersCount" AS followers_count
      FROM "FestivalEdition" ed
      ORDER BY ed."year" DESC, ed."createdAt" DESC
    `,
  ]);

  const editionsByFestival = new Map<
    string,
    Array<{
      id: string;
      festivalId: string;
      slug: string;
      year: number;
      location: string | null;
      locationProvince: string | null;
      locationRegion: string | null;
      locationCountry: string | null;
      locationCountryCode: string | null;
      locationLatitude: number | null;
      locationLongitude: number | null;
      locationPlaceId: string | null;
      startDate: Date | null;
      endDate: Date | null;
      lineupSourceUrl: string | null;
      _count: { entries: number; followers: number };
    }>
  >();

  for (const row of editionRows) {
    let list = editionsByFestival.get(row.festival_id);
    if (!list) {
      list = [];
      editionsByFestival.set(row.festival_id, list);
    }
    list.push({
      id: row.id,
      festivalId: row.festival_id,
      slug: row.slug,
      year: Number(row.year),
      location: row.location,
      locationProvince: row.location_province,
      locationRegion: row.location_region,
      locationCountry: row.location_country,
      locationCountryCode: row.location_country_code,
      locationLatitude: row.location_latitude !== null ? Number(row.location_latitude) : null,
      locationLongitude: row.location_longitude !== null ? Number(row.location_longitude) : null,
      locationPlaceId: row.location_place_id,
      startDate: reviveDate(row.start_date),
      endDate: reviveDate(row.end_date),
      lineupSourceUrl: row.lineup_source_url,
      _count: {
        entries: Number(row.entries_count),
        followers: Number(row.followers_count),
      },
    });
  }

  return festivals.map((fest) => ({
    ...fest,
    editions: editionsByFestival.get(fest.id) ?? [],
  }));
}

type SharedCatalogFestival = Awaited<ReturnType<typeof querySharedCatalogFestivals>>[number];

async function getSharedCatalogFestivals(db: PrismaClient): Promise<SharedCatalogFestival[]> {
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<SharedCatalogFestival[]>(SHARED_CATALOG_CACHE_KEY);
    if (cached) {
      return cached.map((fest) => ({
        ...fest,
        editions: fest.editions.map((ed) => ({
          ...ed,
          startDate: reviveDate(ed.startDate),
          endDate: reviveDate(ed.endDate),
        })),
      }));
    }
  }

  const festivals = await querySharedCatalogFestivals(db);
  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(SHARED_CATALOG_CACHE_KEY, festivals, {
      ttl: CATALOG_CACHE_TTL_S,
      tags: [CATALOG_CACHE_TAG],
      name: "shared-festival-catalog",
    });
  }
  return festivals;
}

export async function listAllCatalogFestivals(userId: string, db: PrismaClient = getDb()) {
  const [festivals, userMemberships] = await Promise.all([
    getSharedCatalogFestivals(db),
    db.userFestivalEdition.findMany({
      where: { userId },
      select: { editionId: true },
    }),
  ]);

  const addedSet = new Set(userMemberships.map((m) => m.editionId));
  return festivals.map((fest) => ({
    ...fest,
    editions: fest.editions.map((ed) => ({
      ...ed,
      isAdded: addedSet.has(ed.id),
    })),
  }));
}

export async function getEditionBySlug(
  slug: string,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestival | null> {
  return db.festivalEdition.findUnique({
    where: { slug },
    include: {
      festival: { select: festivalBrandSelect },
    },
  });
}

export async function getEditionByBrandAndYear(
  brandSlug: string,
  year: number,
  db: PrismaClient = getDb(),
): Promise<EditionSummaryWithFestivalAndCount | null> {
  if (!Number.isInteger(year) || year < 1950 || year > 2100) {
    return null;
  }
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const cacheKey = `edition:${brandSlug}:${year}:v1`;
  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<EditionSummaryWithFestivalAndCount>(cacheKey);
    if (cached) {
      return {
        ...cached,
        startDate: reviveDate(cached.startDate),
        endDate: reviveDate(cached.endDate),
      };
    }
  }

  const row = await db.festivalEdition.findFirst({
    where: {
      year,
      festival: { slug: brandSlug },
    },
    select: {
      ...editionSummarySelect,
      entriesCount: true,
      festival: { select: festivalBrandSelect },
    },
  });

  if (!row) {
    return null;
  }

  const { entriesCount, ...rest } = row;
  const edition: EditionSummaryWithFestivalAndCount = {
    ...rest,
    _count: { entries: entriesCount },
  };

  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(cacheKey, edition, {
      ttl: CATALOG_CACHE_TTL_S,
      tags: [CATALOG_CACHE_TAG, editionCacheTag(brandSlug, year)],
      name: "edition-by-brand-year",
    });
  }

  return edition;
}

export async function getEditionForEditByBrandAndYear(
  brandSlug: string,
  year: number,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestivalAndCount | null> {
  if (!Number.isInteger(year) || year < 1950 || year > 2100) {
    return null;
  }
  return db.festivalEdition.findFirst({
    where: {
      year,
      festival: { slug: brandSlug },
    },
    include: {
      festival: { select: festivalBrandSelect },
      _count: { select: { entries: true } },
    },
  });
}

export async function getEditionWithSiblingYears(
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<number[]> {
  const edition = await db.festivalEdition.findUnique({
    where: { id: editionId },
    select: { festivalId: true },
  });
  if (!edition) return [];
  const siblings = await db.festivalEdition.findMany({
    where: { festivalId: edition.festivalId },
    select: { year: true },
    orderBy: { year: "desc" },
  });
  return siblings.map((s) => s.year);
}

export async function isEditionInUserFestivals(
  userId: string,
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<boolean> {
  const row = await db.userFestivalEdition.findUnique({
    where: { userId_editionId: { userId, editionId } },
    select: { editionId: true },
  });
  return row !== null;
}

export async function addEditionToUserFestivals(
  userId: string,
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestivalAndCount> {
  const [edition, alreadyAdded] = await Promise.all([
    db.festivalEdition.findUnique({
      where: { id: editionId },
      include: {
        festival: { select: festivalBrandSelect },
        _count: { select: { entries: true } },
      },
    }),
    db.userFestivalEdition.findUnique({
      where: { userId_editionId: { userId, editionId } },
      select: { editionId: true },
    }),
  ]);
  if (!edition) {
    throw new DomainError("Edición de festival no encontrada");
  }

  await db.userFestivalEdition.upsert({
    where: { userId_editionId: { userId, editionId } },
    create: { userId, editionId },
    update: {},
  });

  if (!alreadyAdded) {
    await notifyFriendsJoinedFestival(userId, editionId, db);
  }

  await invalidateUserEditionsCache(userId);
  return edition;
}

export async function removeEditionFromUserFestivals(
  userId: string,
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<void> {
  await db.userFestivalEdition.deleteMany({
    where: { userId, editionId },
  });
  await invalidateUserEditionsCache(userId);
}

async function generateUniqueBrandSlug(name: string, db: PrismaClient): Promise<string> {
  const base = slugifyFestivalBrand(name);
  let slug = base;
  let suffix = 2;
  while (await db.festival.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

async function generateUniqueEditionSlug(
  name: string,
  year: number,
  db: PrismaClient,
): Promise<string> {
  const base = slugifyFestival(name, year);
  let slug = base;
  let suffix = 2;
  while (await db.festivalEdition.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

async function assertFestivalCreatorIsAdmin(userId: string, db: PrismaClient): Promise<void> {
  const actor = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true },
  });
  if (!actor?.isActive || actor.role !== "ADMIN") {
    throw new ForbiddenError("Solo los administradores pueden crear festivales o ediciones");
  }
}

/**
 * Creates a standalone parent Festival brand in the shared catalog with only its name
 * and default city/location metadata (annual editions are created separately).
 */
export async function createFestivalBrand(
  rawInput: CreateFestivalBrandInput,
  userId: string,
  db: PrismaClient = getDb(),
): Promise<Festival> {
  await assertFestivalCreatorIsAdmin(userId, db);
  const input = createFestivalBrandSchema.parse(rawInput);
  const normalizedName = normalizeFestivalName(input.name);
  const nextLocation = input.location?.trim() || null;

  try {
    const created = await db.$transaction(async (tx) => {
      const existing = await tx.festival.findUnique({ where: { normalizedName } });
      if (existing) {
        throw new DomainError(
          `Ya existe el festival «${existing.name}» en el catálogo. Puedes crear una nueva edición desde el catálogo.`,
        );
      }

      const brandSlug = await generateUniqueBrandSlug(input.name, tx as unknown as PrismaClient);
      return tx.festival.create({
        data: {
          slug: brandSlug,
          name: input.name,
          normalizedName,
          location: nextLocation,
          locationProvince: nextLocation ? (input.locationProvince ?? null) : null,
          locationRegion: nextLocation ? (input.locationRegion ?? null) : null,
          locationCountry: nextLocation ? (input.locationCountry ?? null) : null,
          locationCountryCode: nextLocation ? (input.locationCountryCode ?? null) : null,
          locationLatitude: nextLocation ? (input.locationLatitude ?? null) : null,
          locationLongitude: nextLocation ? (input.locationLongitude ?? null) : null,
          locationPlaceId: nextLocation ? (input.locationPlaceId ?? null) : null,
          socialLinks: serializeSocialLinks(input.socialLinks ?? []),
          createdById: userId,
        },
      });
    });
    await invalidateCatalogCache();
    return created;
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainError(
        `Ya existe el festival «${input.name}» en el catálogo. Puedes crear una nueva edición desde el catálogo.`,
      );
    }
    throw err;
  }
}

/**
 * Creates a new Festival (or reuses an existing parent Festival with the same normalizedName)
 * along with its requested annual edition, and automatically adds the edition to the creator's
 * "Mis festivales".
 */
export async function createFestival(
  rawInput: CreateFestivalInput,
  userId: string,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestival> {
  await assertFestivalCreatorIsAdmin(userId, db);
  const input = createFestivalSchema.parse(rawInput);

  const cleanedSourceUrl = input.lineupSourceUrl?.trim() || null;
  if (cleanedSourceUrl) {
    validateLineupSourceUrl(cleanedSourceUrl);
  }

  const normalizedName = normalizeFestivalName(input.name);

  try {
    const createdEdition = await db.$transaction(async (tx) => {
      let brand = await tx.festival.findUnique({ where: { normalizedName } });

      if (!brand) {
        const brandSlug = await generateUniqueBrandSlug(input.name, tx as unknown as PrismaClient);
        brand = await tx.festival.create({
          data: {
            slug: brandSlug,
            name: input.name,
            normalizedName,
            location: input.location || null,
            locationProvince: input.locationProvince ?? null,
            locationRegion: input.locationRegion ?? null,
            locationCountry: input.locationCountry ?? null,
            locationCountryCode: input.locationCountryCode ?? null,
            locationLatitude: input.locationLatitude ?? null,
            locationLongitude: input.locationLongitude ?? null,
            locationPlaceId: input.locationPlaceId ?? null,
            createdById: userId,
          },
        });
      }

      const existingEdition = await tx.festivalEdition.findUnique({
        where: { festivalId_year: { festivalId: brand.id, year: input.year } },
      });
      if (existingEdition) {
        throw new DomainError(
          `Ya existe la edición ${brand.name} ${input.year} en el catálogo. Puedes añadirla a tus festivales.`,
        );
      }

      const editionSlug = await generateUniqueEditionSlug(
        brand.name,
        input.year,
        tx as unknown as PrismaClient,
      );

      return tx.festivalEdition.create({
        data: {
          festivalId: brand.id,
          slug: editionSlug,
          year: input.year,
          location: input.location || brand.location || null,
          locationProvince: input.locationProvince ?? brand.locationProvince ?? null,
          locationRegion: input.locationRegion ?? brand.locationRegion ?? null,
          locationCountry: input.locationCountry ?? brand.locationCountry ?? null,
          locationCountryCode: input.locationCountryCode ?? brand.locationCountryCode ?? null,
          locationLatitude: input.locationLatitude ?? brand.locationLatitude ?? null,
          locationLongitude: input.locationLongitude ?? brand.locationLongitude ?? null,
          locationPlaceId: input.locationPlaceId ?? brand.locationPlaceId ?? null,
          startDate: input.startDate ?? null,
          endDate: input.endDate ?? null,
          lineupSourceUrl: cleanedSourceUrl,
          autoSyncEnabled: cleanedSourceUrl ? (input.autoSyncEnabled ?? false) : false,
          syncIntervalHours: input.syncIntervalHours ?? 24,
          createdById: userId,
          followers: {
            create: { userId },
          },
        },
        include: {
          festival: { select: festivalBrandSelect },
        },
      });
    });
    await invalidateCatalogCache();
    return createdEdition;
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainError(
        `Ya existe la edición ${input.name} ${input.year} en el catálogo. Puedes añadirla a tus festivales.`,
      );
    }
    throw err;
  }
}

/**
 * Adds a new annual edition to an existing parent Festival brand, inheriting its default
 * location unless overridden, and adds it to the creator's "Mis festivales".
 */
export async function createFestivalEdition(
  rawInput: CreateFestivalEditionInput,
  userId: string,
  db: PrismaClient = getDb(),
): Promise<EditionWithFestival> {
  await assertFestivalCreatorIsAdmin(userId, db);
  const input = createFestivalEditionSchema.parse(rawInput);

  const cleanedSourceUrl = input.lineupSourceUrl?.trim() || null;
  if (cleanedSourceUrl) {
    validateLineupSourceUrl(cleanedSourceUrl);
  }

  try {
    const createdEdition = await db.$transaction(async (tx) => {
      const brand = await tx.festival.findUnique({ where: { id: input.festivalId } });
      if (!brand) {
        throw new DomainError("Festival no encontrado");
      }

      const existingEdition = await tx.festivalEdition.findUnique({
        where: { festivalId_year: { festivalId: brand.id, year: input.year } },
      });
      if (existingEdition) {
        throw new DomainError(`La edición ${brand.name} ${input.year} ya existe en el catálogo`);
      }

      const hasCustomLocation = Boolean(input.location?.trim());
      const editionSlug = await generateUniqueEditionSlug(
        brand.name,
        input.year,
        tx as unknown as PrismaClient,
      );

      return tx.festivalEdition.create({
        data: {
          festivalId: brand.id,
          slug: editionSlug,
          year: input.year,
          location: hasCustomLocation ? (input.location ?? null) : brand.location,
          locationProvince: hasCustomLocation
            ? (input.locationProvince ?? null)
            : brand.locationProvince,
          locationRegion: hasCustomLocation ? (input.locationRegion ?? null) : brand.locationRegion,
          locationCountry: hasCustomLocation
            ? (input.locationCountry ?? null)
            : brand.locationCountry,
          locationCountryCode: hasCustomLocation
            ? (input.locationCountryCode ?? null)
            : brand.locationCountryCode,
          locationLatitude: hasCustomLocation
            ? (input.locationLatitude ?? null)
            : brand.locationLatitude,
          locationLongitude: hasCustomLocation
            ? (input.locationLongitude ?? null)
            : brand.locationLongitude,
          locationPlaceId: hasCustomLocation
            ? (input.locationPlaceId ?? null)
            : brand.locationPlaceId,
          startDate: input.startDate ?? null,
          endDate: input.endDate ?? null,
          lineupSourceUrl: cleanedSourceUrl,
          autoSyncEnabled: cleanedSourceUrl ? (input.autoSyncEnabled ?? false) : false,
          syncIntervalHours: input.syncIntervalHours ?? 24,
          createdById: userId,
          followers: {
            create: { userId },
          },
        },
        include: {
          festival: { select: festivalBrandSelect },
        },
      });
    });
    await invalidateCatalogCache();
    return createdEdition;
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainError(`La edición para el año ${input.year} ya existe en el catálogo`);
    }
    throw err;
  }
}

export async function updateFestival(
  rawInput: UpdateFestivalInput,
  db: PrismaClient = getDb(),
  options: { actorUserId?: string | null } = {},
): Promise<EditionWithFestival> {
  const input = updateFestivalSchema.parse(rawInput);

  const existing = await db.festivalEdition.findUnique({
    where: { id: input.festivalId },
    include: { festival: true },
  });
  if (!existing) {
    throw new DomainError("Edición de festival no encontrada");
  }

  // Check year conflict within the same festival brand
  if (existing.year !== input.year) {
    const conflict = await db.festivalEdition.findUnique({
      where: { festivalId_year: { festivalId: existing.festivalId, year: input.year } },
      select: { id: true },
    });
    if (conflict) {
      throw new DomainError(`Ya existe otra edición para el año ${input.year}`);
    }
  }

  // Update brand name if changed (ensuring no duplicate normalizedName)
  const nextNormalizedName = normalizeFestivalName(input.name);
  if (nextNormalizedName !== existing.festival.normalizedName) {
    const nameConflict = await db.festival.findUnique({
      where: { normalizedName: nextNormalizedName },
      select: { id: true },
    });
    if (nameConflict && nameConflict.id !== existing.festivalId) {
      throw new DomainError(`Ya existe otro festival llamado «${input.name}»`);
    }
  }

  const nextLocation = input.location || null;
  const nextStart = input.startDate ?? null;
  const nextEnd = input.endDate ?? null;

  const metadataChanged =
    existing.location !== nextLocation ||
    (existing.startDate?.toISOString() ?? null) !== (nextStart?.toISOString() ?? null) ||
    (existing.endDate?.toISOString() ?? null) !== (nextEnd?.toISOString() ?? null);

  const updated = await db.$transaction(async (tx) => {
    await tx.festival.update({
      where: { id: existing.festivalId },
      data: {
        name: input.name,
        normalizedName: nextNormalizedName,
      },
    });

    return tx.festivalEdition.update({
      where: { id: input.festivalId },
      data: {
        year: input.year,
        location: nextLocation,
        locationProvince: input.locationProvince ?? null,
        locationRegion: input.locationRegion ?? null,
        locationCountry: input.locationCountry ?? null,
        locationCountryCode: input.locationCountryCode ?? null,
        locationLatitude: input.locationLatitude ?? null,
        locationLongitude: input.locationLongitude ?? null,
        locationPlaceId: input.locationPlaceId ?? null,
        startDate: nextStart,
        endDate: nextEnd,
      },
      include: {
        festival: { select: festivalBrandSelect },
      },
    });
  });

  if (metadataChanged) {
    await notifyFestivalMetadataUpdated(updated.id, {
      excludeUserId: options.actorUserId ?? null,
      db,
    });
  }

  await invalidateCatalogCache();
  return updated;
}

export async function updateFestivalBrand(
  rawInput: UpdateFestivalBrandInput,
  db: PrismaClient = getDb(),
): Promise<Festival> {
  const input = updateFestivalBrandSchema.parse(rawInput);

  const existing = await db.festival.findUnique({
    where: { id: input.festivalId },
  });
  if (!existing) {
    throw new DomainError("Festival no encontrado");
  }

  const nextNormalizedName = normalizeFestivalName(input.name);
  if (nextNormalizedName !== existing.normalizedName) {
    const conflict = await db.festival.findUnique({
      where: { normalizedName: nextNormalizedName },
      select: { id: true },
    });
    if (conflict && conflict.id !== existing.id) {
      throw new DomainError(`Ya existe otro festival llamado «${input.name}»`);
    }
  }

  const nextLocation = input.location?.trim() || null;

  try {
    const updatedBrand = await db.festival.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        normalizedName: nextNormalizedName,
        location: nextLocation,
        locationProvince: nextLocation ? (input.locationProvince ?? null) : null,
        locationRegion: nextLocation ? (input.locationRegion ?? null) : null,
        locationCountry: nextLocation ? (input.locationCountry ?? null) : null,
        locationCountryCode: nextLocation ? (input.locationCountryCode ?? null) : null,
        locationLatitude: nextLocation ? (input.locationLatitude ?? null) : null,
        locationLongitude: nextLocation ? (input.locationLongitude ?? null) : null,
        locationPlaceId: nextLocation ? (input.locationPlaceId ?? null) : null,
        ...(input.socialLinks !== undefined
          ? { socialLinks: serializeSocialLinks(input.socialLinks) }
          : {}),
      },
    });
    await invalidateCatalogCache();
    return updatedBrand;
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainError(`Ya existe otro festival llamado «${input.name}»`);
    }
    throw err;
  }
}

export async function updateFestivalEdition(
  rawInput: UpdateFestivalEditionInput,
  db: PrismaClient = getDb(),
  options: { actorUserId?: string | null } = {},
): Promise<EditionWithFestival> {
  const input = updateFestivalEditionSchema.parse(rawInput);

  const existing = await db.festivalEdition.findUnique({
    where: { id: input.editionId },
  });
  if (!existing) {
    throw new DomainError("Edición de festival no encontrada");
  }

  if (existing.year !== input.year) {
    const conflict = await db.festivalEdition.findUnique({
      where: { festivalId_year: { festivalId: existing.festivalId, year: input.year } },
      select: { id: true },
    });
    if (conflict && conflict.id !== existing.id) {
      throw new DomainError(`Ya existe otra edición para el año ${input.year}`);
    }
  }

  const hasSourceUrlUpdate = input.lineupSourceUrl !== undefined;
  const cleanedSourceUrl = hasSourceUrlUpdate ? input.lineupSourceUrl?.trim() || null : undefined;
  if (cleanedSourceUrl) {
    validateLineupSourceUrl(cleanedSourceUrl);
  }

  const nextLocation = input.location?.trim() || null;
  const nextStart = input.startDate ?? null;
  const nextEnd = input.endDate ?? null;

  const metadataChanged =
    existing.location !== nextLocation ||
    (existing.startDate?.toISOString() ?? null) !== (nextStart?.toISOString() ?? null) ||
    (existing.endDate?.toISOString() ?? null) !== (nextEnd?.toISOString() ?? null);

  let updated: EditionWithFestival;
  try {
    updated = await db.festivalEdition.update({
      where: { id: existing.id },
      data: {
        year: input.year,
        location: nextLocation,
        locationProvince: nextLocation ? (input.locationProvince ?? null) : null,
        locationRegion: nextLocation ? (input.locationRegion ?? null) : null,
        locationCountry: nextLocation ? (input.locationCountry ?? null) : null,
        locationCountryCode: nextLocation ? (input.locationCountryCode ?? null) : null,
        locationLatitude: nextLocation ? (input.locationLatitude ?? null) : null,
        locationLongitude: nextLocation ? (input.locationLongitude ?? null) : null,
        locationPlaceId: nextLocation ? (input.locationPlaceId ?? null) : null,
        startDate: nextStart,
        endDate: nextEnd,
        ...(hasSourceUrlUpdate
          ? {
              lineupSourceUrl: cleanedSourceUrl ?? null,
              ...(cleanedSourceUrl ? {} : { autoSyncEnabled: false }),
            }
          : {}),
      },
      include: {
        festival: { select: festivalBrandSelect },
      },
    });
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainError(`Ya existe otra edición para el año ${input.year}`);
    }
    throw err;
  }

  if (metadataChanged) {
    await notifyFestivalMetadataUpdated(updated.id, {
      excludeUserId: options.actorUserId ?? null,
      db,
    });
  }

  await invalidateCatalogCache();
  return updated;
}

export async function deleteFestivalEdition(
  editionId: string,
  db: PrismaClient = getDb(),
): Promise<void> {
  const edition = await db.festivalEdition.findUnique({
    where: { id: editionId },
    select: { id: true },
  });
  if (!edition) {
    throw new DomainError("Edición de festival no encontrada");
  }

  await db.festivalEdition.delete({ where: { id: editionId } });
  await invalidateCatalogCache();
}

export async function deleteFestivalBrand(
  festivalId: string,
  db: PrismaClient = getDb(),
  options: { mediaDir?: string } = {},
): Promise<void> {
  const existing = await db.festival.findUnique({
    where: { id: festivalId },
    select: { id: true, logoPath: true },
  });
  if (!existing) {
    throw new DomainError("Festival no encontrado");
  }
  await db.festival.delete({ where: { id: festivalId } });
  await invalidateCatalogCache();
  if (existing.logoPath) {
    await deleteMediaFile(existing.logoPath, options.mediaDir);
  }
}

export async function uploadFestivalLogo(
  festivalId: string,
  buffer: Buffer,
  userId: string,
  options: { db?: PrismaClient; mediaDir?: string } = {},
): Promise<{ logoPath: string }> {
  const db = options.db ?? getDb();
  await assertFestivalCreatorIsAdmin(userId, db);

  const existing = await db.festival.findUnique({
    where: { id: festivalId },
    select: { id: true, logoPath: true },
  });
  if (!existing) {
    throw new DomainError("Festival no encontrado");
  }

  const nextLogoPath = await processAndSaveFestivalLogo({
    buffer,
    festivalId: existing.id,
    previousLogoPath: existing.logoPath,
    mediaDir: options.mediaDir,
  });

  await db.festival.update({
    where: { id: existing.id },
    data: { logoPath: nextLogoPath },
  });

  await invalidateCatalogCache();
  return { logoPath: nextLogoPath };
}

export async function removeFestivalLogo(
  festivalId: string,
  userId: string,
  options: { db?: PrismaClient; mediaDir?: string } = {},
): Promise<{ logoPath: null }> {
  const db = options.db ?? getDb();
  await assertFestivalCreatorIsAdmin(userId, db);

  const existing = await db.festival.findUnique({
    where: { id: festivalId },
    select: { id: true, logoPath: true },
  });
  if (!existing) {
    throw new DomainError("Festival no encontrado");
  }

  await db.festival.update({
    where: { id: existing.id },
    data: { logoPath: null },
  });

  await invalidateCatalogCache();
  if (existing.logoPath) {
    await deleteMediaFile(existing.logoPath, options.mediaDir);
  }

  return { logoPath: null };
}

const HOME_QUEUE_LIMIT = 24;
const HOME_RECENTLY_RATED_LIMIT = 6;

interface HomeEntryQueueRow {
  entryId: string;
  at: Date;
}

/**
 * Builds the "up next" queue and "recently rated" lists for the home screens using bounded
 * entry-level queries: queue candidates are capped at HOME_QUEUE_LIMIT (with an exact
 * queueTotal count), recently rated is capped at HOME_RECENTLY_RATED_LIMIT, and only the
 * winning entries are hydrated in a single roundtrip.
 */
export async function listHomeEntriesForEditions(
  userId: string,
  editionIds: ReadonlyArray<string>,
  db: PrismaClient = getDb(),
  queueEditionIds?: ReadonlyArray<string>,
) {
  if (editionIds.length === 0) {
    return { queue: [], queueTotal: 0, recentlyRated: [] };
  }

  const effectiveQueueEditionIds = queueEditionIds ?? editionIds;
  const canUseRuntimeCache = isRuntimeCacheEnabled() && db === getDb();
  const scopeHash = createHash("sha256")
    .update(`${[...editionIds].sort().join(",")}|${[...effectiveQueueEditionIds].sort().join(",")}`)
    .digest("hex")
    .slice(0, 12);
  const cacheKey = `user:${userId}:home-entries:${scopeHash}:v3`;

  type CachedHomeEntry = {
    entryId: string;
    festivalId: string;
    billingName: string;
    subtitle: string | null;
    day: string | null;
    stage: string | null;
    setTime: string | null;
    isCollaboration: boolean;
    preRating: number | null;
    status: ArtistStatus;
    preNotes: string;
    liveRating: number | null;
    liveNotes: string;
    imagePath: string | null;
    artists: Array<{
      id: string;
      name: string;
      country: string | null;
      imagePath: string | null;
      rating: number | null;
      notes: string;
      syncStatus: SyncStatus;
    }>;
    festivalSlug: string;
    festivalBrandSlug: string;
    festivalName: string;
    festivalYear: number;
    isFestivalPast: boolean;
  };

  if (canUseRuntimeCache) {
    const cached = await runtimeCacheGet<{
      queue: CachedHomeEntry[];
      queueTotal: number;
      recentlyRated: CachedHomeEntry[];
    }>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const entryInEditions = { editionId: { in: [...editionIds] } };
  const entryInQueueEditions = { editionId: { in: [...effectiveQueueEditionIds] } };
  const hasQueueEditions = effectiveQueueEditionIds.length > 0;

  const [listeningStates, pendingStates, implicitPendingEntries, ratedStates, queueTotal] =
    await Promise.all([
      hasQueueEditions
        ? db.userEntryState.findMany({
            where: { userId, status: "LISTENING", entry: entryInQueueEditions },
            orderBy: { updatedAt: "desc" },
            take: HOME_QUEUE_LIMIT,
            select: { entryId: true, updatedAt: true },
          })
        : Promise.resolve([]),
      hasQueueEditions
        ? db.userEntryState.findMany({
            where: {
              userId,
              status: { in: ["PENDING", "DISCARDED"] },
              entry: entryInQueueEditions,
            },
            orderBy: { updatedAt: "desc" },
            take: HOME_QUEUE_LIMIT,
            select: { entryId: true, updatedAt: true },
          })
        : Promise.resolve([]),
      // Entries without a state row behave as implicit PENDING.
      hasQueueEditions
        ? db.festivalEntry.findMany({
            where: { ...entryInQueueEditions, userStates: { none: { userId } } },
            orderBy: { updatedAt: "desc" },
            take: HOME_QUEUE_LIMIT,
            select: { id: true, updatedAt: true },
          })
        : Promise.resolve([]),
      db.userEntryState.findMany({
        where: {
          userId,
          OR: [
            { preRating: { not: null }, status: { not: "DISCARDED" } },
            { liveRating: { not: null } },
          ],
          entry: entryInEditions,
        },
        orderBy: { updatedAt: "desc" },
        take: HOME_RECENTLY_RATED_LIMIT,
        select: { entryId: true, updatedAt: true },
      }),
      hasQueueEditions
        ? db.festivalEntry.count({
            where: {
              ...entryInQueueEditions,
              NOT: {
                userStates: {
                  some: {
                    userId,
                    status: "RATED",
                  },
                },
              },
            },
          })
        : Promise.resolve(0),
    ]);

  const pendingMerged: HomeEntryQueueRow[] = [
    ...pendingStates.map((s) => ({ entryId: s.entryId, at: s.updatedAt })),
    ...implicitPendingEntries.map((e) => ({ entryId: e.id, at: e.updatedAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const queueIds = [
    ...listeningStates.map((s) => s.entryId),
    ...pendingMerged.map((p) => p.entryId),
  ].slice(0, HOME_QUEUE_LIMIT);
  const ratedIds = ratedStates.map((s) => s.entryId);

  const winnerIds = [...new Set([...queueIds, ...ratedIds])];
  if (winnerIds.length === 0) {
    return { queue: [], queueTotal, recentlyRated: [] };
  }

  const entries = await db.festivalEntry.findMany({
    where: { id: { in: winnerIds } },
    select: {
      id: true,
      editionId: true,
      billingName: true,
      subtitle: true,
      day: true,
      stage: true,
      setTime: true,
      edition: {
        select: {
          id: true,
          slug: true,
          year: true,
          startDate: true,
          endDate: true,
          festival: { select: { slug: true, name: true } },
        },
      },
      artists: {
        orderBy: { position: "asc" },
        select: {
          artist: {
            select: {
              id: true,
              name: true,
              country: true,
              imagePath: true,
              syncStatus: true,
              userStates: {
                where: { userId },
                take: 1,
                select: { rating: true, notes: true },
              },
            },
          },
        },
      },
      userStates: {
        where: { userId },
        take: 1,
        select: {
          status: true,
          preRating: true,
          preNotes: true,
          preRatedAt: true,
          liveRating: true,
          liveNotes: true,
        },
      },
    },
  });

  const entryById = new Map(entries.map((entry) => [entry.id, entry]));

  const hydrate = (entryId: string): CachedHomeEntry | null => {
    const entry = entryById.get(entryId);
    if (!entry) return null;
    const state = entry.userStates[0];
    const normalizedState = normalizeLegacyEntryState(state?.status, state?.preRating);
    const artists = entry.artists.map((link) => ({
      id: link.artist.id,
      name: link.artist.name,
      country: link.artist.country,
      imagePath: link.artist.imagePath,
      rating: link.artist.userStates[0]?.rating ?? null,
      notes: link.artist.userStates[0]?.notes ?? "",
      syncStatus: link.artist.syncStatus,
    }));
    return {
      entryId: entry.id,
      festivalId: entry.editionId,
      billingName: entry.billingName,
      subtitle: entry.subtitle,
      day: entry.day,
      stage: entry.stage,
      setTime: entry.setTime,
      isCollaboration: artists.length > 1,
      preRating: normalizedState.preRating,
      status: normalizedState.status,
      preNotes: state?.preNotes ?? "",
      liveRating: state?.liveRating ?? null,
      liveNotes: state?.liveNotes ?? "",
      imagePath: entry.artists.find((link) => link.artist.imagePath)?.artist.imagePath ?? null,
      artists,
      festivalSlug: entry.edition.slug,
      festivalBrandSlug: entry.edition.festival.slug,
      festivalName: entry.edition.festival.name,
      festivalYear: Number(entry.edition.year),
      isFestivalPast: isEditionPast(entry.edition),
    };
  };

  const result = {
    queue: queueIds.map(hydrate).filter((entry): entry is CachedHomeEntry => entry !== null),
    queueTotal,
    recentlyRated: ratedIds
      .map(hydrate)
      .filter((entry): entry is CachedHomeEntry => entry !== null),
  };

  if (canUseRuntimeCache) {
    scheduleRuntimeCacheSet(cacheKey, result, {
      ttl: CATALOG_CACHE_TTL_S,
      tags: [CATALOG_CACHE_TAG, userEditionsCacheTag(userId), userLineupCacheTag(userId)],
      name: "user-home-entries",
    });
  }

  return result;
}

export async function listHomeEntries(userId: string, db: PrismaClient = getDb()) {
  const myEditions = await db.userFestivalEdition.findMany({
    where: { userId },
    select: {
      editionId: true,
      edition: { select: { startDate: true, endDate: true, year: true } },
    },
  });
  const upcomingIds = myEditions.filter((m) => !isEditionPast(m.edition)).map((m) => m.editionId);
  return listHomeEntriesForEditions(
    userId,
    myEditions.map((m) => m.editionId),
    db,
    upcomingIds,
  );
}

export async function listEditionHomeEntries(
  userId: string,
  editionId: string,
  db: PrismaClient = getDb(),
) {
  const edition = await db.festivalEdition.findUnique({
    where: { id: editionId },
    select: { startDate: true, endDate: true, year: true },
  });
  const queueEditionIds = edition && isEditionPast(edition) ? [] : [editionId];
  return listHomeEntriesForEditions(userId, [editionId], db, queueEditionIds);
}
