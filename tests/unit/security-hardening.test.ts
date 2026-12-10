import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeNextPath } from "@/domain/auth-redirect";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { isValidPushEndpoint } from "@/domain/push";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  assertPublicHostnameResolvesSafely,
  fetchAndExtractFestivalLineup,
  isPrivateIpAddress,
  validateLineupSourceUrl,
} from "@/server/clients/lineup-source";
import { cleanEnvString, isBootstrapAdminConfigured, readBootstrapAdminEnv } from "@/server/env";
import { downloadAndSaveMedia, resolveExternalMediaUrl } from "@/server/media-storage";
import { updateEntrySchedule } from "@/server/services/entries";

const mockRequireActionAdmin = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/i18n/server", () => ({
  getServerDictionary: async () => ({
    locale: "es-ES",
    dict: {
      common: {
        invalidData: "Datos no válidos",
        unexpectedError: "Ha ocurrido un error inesperado",
      },
      errors: {
        importLineup: "Error al guardar el cartel",
        disambiguateArtist: "Error al reasignar el artista",
      },
    },
  }),
}));

vi.mock("@/server/auth/dal", () => ({
  requireActionAdmin: () => mockRequireActionAdmin(),
  requireActionUser: vi.fn(),
}));

vi.mock("@/server/services/importer", () => ({
  importFestivalLineup: vi.fn(),
}));

vi.mock("@/server/services/artists", () => ({
  disambiguateArtist: vi.fn(),
  getArtistDetail: vi.fn(),
  searchCatalogArtists: vi.fn(),
  updateAlbumCustomUrl: vi.fn(),
  updateAlbumPin: vi.fn(),
  updateArtistNotes: vi.fn(),
  updateArtistRating: vi.fn(),
  updateArtistStatus: vi.fn(),
}));

import { disambiguateArtistAction } from "@/actions/artist-actions";
import { importLineupAction } from "@/actions/import-actions";

describe("unit: security hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks non-ADMIN users from importLineupAction and disambiguateArtistAction", async () => {
    mockRequireActionAdmin.mockRejectedValue(new ForbiddenError());

    const importRes = await importLineupAction({
      festivalId: "ed_1",
      rows: [
        {
          billingName: "Artist",
          artistNames: ["Artist"],
          subtitle: null,
          day: null,
          stage: null,
          setTime: null,
          included: true,
        },
      ],
    });
    const disambiguateRes = await disambiguateArtistAction({
      artistId: "art_1",
      mbid: "11111111-1111-4111-8111-111111111111",
    });

    expect(mockRequireActionAdmin).toHaveBeenCalledTimes(2);
    expect(importRes).toEqual({
      ok: false,
      error: "No tienes permisos para realizar esta acción",
    });
    expect(disambiguateRes).toEqual({
      ok: false,
      error: "No tienes permisos para realizar esta acción",
    });
  });

  it("rejects shared schedule modifications when allowSharedSchedule is false while allowing personal live reviews", async () => {
    const festivalEntryUpdate = vi.fn();
    const userEntryStateUpsert = vi.fn().mockResolvedValue({
      liveRating: 4,
      liveNotes: "Great live set",
    });
    let mockDb: PrismaClient;
    mockDb = {
      $transaction: vi.fn(async (callback: (tx: PrismaClient) => unknown) => callback(mockDb)),
      festivalEntry: {
        findUnique: vi.fn().mockResolvedValue({
          id: "entry_1",
          editionId: "edition_1",
          day: "Friday",
          stage: "Main",
          setTime: "21:00",
        }),
        update: festivalEntryUpdate,
      },
      userFestivalEdition: {
        findUnique: vi.fn().mockResolvedValue({ editionId: "edition_1" }),
      },
      userEntryState: {
        upsert: userEntryStateUpsert,
        findUnique: vi.fn(),
      },
    } as unknown as PrismaClient;

    await expect(
      updateEntrySchedule(
        "user_1",
        { entryId: "entry_1", day: "Saturday", liveRating: 4 },
        mockDb,
        { allowSharedSchedule: false },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    // Omitting options must fail-closed (never allow shared schedule edits by default)
    await expect(
      updateEntrySchedule("user_1", { entryId: "entry_1", day: "Saturday" }, mockDb),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(festivalEntryUpdate).not.toHaveBeenCalled();

    const okResult = await updateEntrySchedule(
      "user_1",
      { entryId: "entry_1", liveRating: 4, liveNotes: "Great live set" },
      mockDb,
      { allowSharedSchedule: false },
    );
    expect(okResult).toEqual({
      id: "entry_1",
      day: "Friday",
      stage: "Main",
      setTime: "21:00",
      slots: [{ day: "Friday", stage: "Main", setTime: "21:00" }],
      liveRating: 4,
      liveNotes: "Great live set",
    });
    expect(festivalEntryUpdate).not.toHaveBeenCalled();
    expect(userEntryStateUpsert).toHaveBeenCalledTimes(1);
  });

  it("identifies private/internal IPv4 and IPv6 addresses and blocks SSRF redirects", async () => {
    expect(isPrivateIpAddress("127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("10.0.0.5")).toBe(true);
    expect(isPrivateIpAddress("172.16.4.1")).toBe(true);
    expect(isPrivateIpAddress("192.168.1.20")).toBe(true);
    expect(isPrivateIpAddress("169.254.169.254")).toBe(true);
    expect(isPrivateIpAddress("::")).toBe(true);
    expect(isPrivateIpAddress("::1")).toBe(true);
    expect(isPrivateIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("64:ff9b::1")).toBe(true);
    expect(isPrivateIpAddress("2002:c0a8:101::1")).toBe(true);
    expect(isPrivateIpAddress("fd12::1")).toBe(true);
    expect(isPrivateIpAddress("fe80::1")).toBe(true);
    expect(isPrivateIpAddress("ff02::1")).toBe(true);
    expect(isPrivateIpAddress("8.8.8.8")).toBe(false);
    expect(isPrivateIpAddress("1.1.1.1")).toBe(false);

    expect(() => validateLineupSourceUrl("https://user:pass@example.com/lineup")).toThrow(
      DomainError,
    );
    expect(() => validateLineupSourceUrl("https://example.com:8443/lineup")).toThrow(DomainError);
    expect(() => validateLineupSourceUrl("https://localhost./lineup")).toThrow(DomainError);

    type LookupFn = NonNullable<Parameters<typeof assertPublicHostnameResolvesSafely>[1]>;

    await expect(
      assertPublicHostnameResolvesSafely(
        "rebind.example.com",
        vi.fn(async () => [{ address: "127.0.0.1", family: 4 }]) as unknown as LookupFn,
      ),
    ).rejects.toBeInstanceOf(DomainError);

    await expect(
      assertPublicHostnameResolvesSafely(
        "broken.example.com",
        vi.fn(async () => {
          throw new Error("ENOTFOUND");
        }) as unknown as LookupFn,
      ),
    ).rejects.toBeInstanceOf(DomainError);

    await expect(
      assertPublicHostnameResolvesSafely(
        "public.example.com",
        vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) as unknown as LookupFn,
      ),
    ).resolves.toBeUndefined();

    const redirectFetch = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        }),
    );

    await expect(
      fetchAndExtractFestivalLineup("https://festival.example.com/lineup", {
        festivalName: "Test",
        festivalYear: 2026,
        force: true,
        fetchImpl: redirectFetch,
      }),
    ).rejects.toBeInstanceOf(DomainError);
    expect(redirectFetch).toHaveBeenCalledTimes(1);
  });

  it("sanitizes auth redirect paths against open redirects and control chars", () => {
    expect(sanitizeNextPath("/festivals/rewire/2027?q=a")).toBe("/festivals/rewire/2027?q=a");
    expect(sanitizeNextPath("//evil.com")).toBe("/");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("https://evil.com")).toBe("/");
    expect(sanitizeNextPath("/ok\r\nSet-Cookie:x")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
  });

  it("strips accidental quotes from env strings and detects bootstrap admin config", () => {
    expect(cleanEnvString(' "admin" ')).toBe("admin");
    expect(cleanEnvString("'secret123'")).toBe("secret123");
    expect(cleanEnvString(' "" ')).toBeUndefined();

    const prevUser = process.env.ADMIN_USERNAME;
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPass = process.env.ADMIN_PASSWORD;

    try {
      process.env.ADMIN_USERNAME = '"admin"';
      process.env.ADMIN_EMAIL = '"admin@example.com"';
      process.env.ADMIN_PASSWORD = '"supersecret123"';

      expect(isBootstrapAdminConfigured()).toBe(true);
      expect(readBootstrapAdminEnv()).toEqual({
        username: "admin",
        email: "admin@example.com",
        password: "supersecret123",
        partiallyConfigured: false,
      });

      delete process.env.ADMIN_PASSWORD;
      expect(isBootstrapAdminConfigured()).toBe(false);
      expect(readBootstrapAdminEnv().partiallyConfigured).toBe(true);
    } finally {
      if (prevUser === undefined) delete process.env.ADMIN_USERNAME;
      else process.env.ADMIN_USERNAME = prevUser;

      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;

      if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPass;
    }
  });

  it("hardens Web Push endpoints against non-443 ports, CGNAT, and IPv4-mapped IPv6", () => {
    expect(isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isValidPushEndpoint("https://web.push.apple.com:443/QG-test")).toBe(true);
    expect(isValidPushEndpoint("https://fcm.googleapis.com:8443/fcm/send/abc")).toBe(false);
    expect(isValidPushEndpoint("https://100.64.0.1/push")).toBe(false);
    expect(isValidPushEndpoint("https://[::ffff:127.0.0.1]/push")).toBe(false);
    expect(isValidPushEndpoint("https://[::]/push")).toBe(false);
    expect(isValidPushEndpoint("https://localhost./push")).toBe(false);
  });

  it("blocks DNS-rebinding SSRF to private IPs in external media resolution and download", async () => {
    const privateLookup = vi.fn().mockResolvedValue([{ address: "169.254.169.254", family: 4 }]);
    const fetchSpy = vi.fn();

    const resolved = await resolveExternalMediaUrl({
      url: "https://rebind.example.com/artist.jpg",
      fetchImpl: fetchSpy as unknown as typeof fetch,
      lookupImpl: privateLookup as unknown as NonNullable<
        Parameters<typeof resolveExternalMediaUrl>[0]["lookupImpl"]
      >,
    });
    expect(resolved).toBeNull();

    const downloaded = await downloadAndSaveMedia({
      url: "https://rebind.example.com/artist.jpg",
      bucket: "artists",
      baseName: "ssrf_test",
      fetchImpl: fetchSpy as unknown as typeof fetch,
      lookupImpl: privateLookup as unknown as NonNullable<
        Parameters<typeof downloadAndSaveMedia>[0]["lookupImpl"]
      >,
    });
    expect(downloaded).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
