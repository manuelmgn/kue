import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { isRuntimeCacheEnabled, runtimeCacheGet } from "@/server/cache/runtime-cache";
import { clearPlaceNameCache, getLocalizedPlaceName } from "@/server/clients/places";
import { normalizePostgresConnectionString } from "@/server/db";
import { listHomeEntriesForEditions } from "@/server/services/festivals";
import { getIncomingFriendRequestsCount } from "@/server/services/friends";
import { listCoincidingFriendsForEdition } from "@/server/services/group-planning";

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  clearPlaceNameCache();
});
afterAll(() => server.close());

describe("unit: performance optimizations and negative caches", () => {
  it("caches negative/failed Open-Meteo lookups so repeated SSR renders never re-block", async () => {
    let attempts = 0;
    server.use(
      http.get("https://geocoding-api.open-meteo.com/v1/get", () => {
        attempts += 1;
        return new HttpResponse(null, { status: 503 });
      }),
    );

    expect(await getLocalizedPlaceName("123456", "es", "Porto")).toBe("Porto");
    expect(await getLocalizedPlaceName("123456", "es", "Porto")).toBe("Porto");
    expect(await getLocalizedPlaceName("123456", "es", "Oporto")).toBe("Oporto");
    expect(attempts).toBe(1);
  });

  it("counts incoming pending friend requests with a single count query", async () => {
    const countMock = vi.fn().mockResolvedValue(3);
    const mockDb = {
      friendship: { count: countMock },
    } as unknown as PrismaClient;

    const count = await getIncomingFriendRequestsCount("user_1", mockDb);
    expect(count).toBe(3);
    expect(countMock).toHaveBeenCalledWith({
      where: {
        addresseeId: "user_1",
        status: "PENDING",
        requester: { isActive: true },
      },
    });
  });

  it("loads coinciding friends for a single edition without scanning unrelated editions", async () => {
    const findManyFriendships = vi.fn().mockResolvedValue([
      { requesterId: "viewer_1", addresseeId: "friend_a" },
      { requesterId: "friend_b", addresseeId: "viewer_1" },
    ]);
    const findManyUsers = vi.fn().mockResolvedValue([
      {
        id: "friend_a",
        username: "ana",
        displayName: "Ana",
        avatarPath: null,
        isActive: true,
        festivalsVisibility: "FRIENDS",
        ratingsVisibility: "FRIENDS",
      },
    ]);

    const mockDb = {
      friendship: { findMany: findManyFriendships },
      user: { findMany: findManyUsers },
    } as unknown as PrismaClient;

    const result = await listCoincidingFriendsForEdition("viewer_1", "ed_2027", mockDb);
    expect(result).toEqual([
      {
        id: "friend_a",
        username: "ana",
        displayName: "Ana",
        avatarPath: null,
        ratingsVisible: true,
      },
    ]);
    expect(findManyUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ["friend_a", "friend_b"] },
          editions: { some: { editionId: "ed_2027" } },
        }),
      }),
    );
  });

  it("disables Vercel Runtime Cache cleanly in test environments", async () => {
    expect(isRuntimeCacheEnabled()).toBe(false);
    expect(await runtimeCacheGet("catalog:festivals:v1")).toBeNull();
  });

  it("hydrates home entries with entry-level state and flat artist ratings without bio", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const userEntryStateFindMany = vi
      .fn()
      .mockResolvedValueOnce([]) // listening
      .mockResolvedValueOnce([]) // pending
      .mockResolvedValueOnce([{ entryId: "entry_1", updatedAt: now }]); // recently rated

    const festivalEntryFindMany = vi
      .fn()
      .mockResolvedValueOnce([]) // implicit pending entries
      .mockResolvedValueOnce([
        {
          id: "entry_1",
          billingName: "Fontaines D.C.",
          subtitle: null,
          edition: {
            id: "ed_1",
            slug: "kalorama-2026",
            year: 2026,
            festival: { slug: "kalorama", name: "Kalorama" },
          },
          artists: [
            {
              artist: {
                id: "art_1",
                name: "Fontaines D.C.",
                imagePath: "artists/art_1-abc.jpg",
                userStates: [{ rating: 5 }],
              },
            },
          ],
          userStates: [{ status: "RATED", preRating: 4, preNotes: "Brutal", preRatedAt: now }],
        },
      ]);

    const entryCount = vi.fn().mockResolvedValueOnce(42);
    const mockDb = {
      userEntryState: { findMany: userEntryStateFindMany },
      festivalEntry: { findMany: festivalEntryFindMany, count: entryCount },
    } as unknown as PrismaClient;

    const result = await listHomeEntriesForEditions("user_1", ["ed_1"], mockDb);
    expect(result.queueTotal).toBe(42);
    expect(result.recentlyRated).toHaveLength(1);
    expect(result.recentlyRated[0]?.billingName).toBe("Fontaines D.C.");
    expect(result.recentlyRated[0]?.preRating).toBe(4);
    expect(result.recentlyRated[0]?.festivalSlug).toBe("kalorama-2026");
    expect(result.recentlyRated[0]?.artists[0]?.rating).toBe(5);

    const hydrationCall = festivalEntryFindMany.mock.calls[1]?.[0];
    expect(hydrationCall).toHaveProperty("select");
    expect(hydrationCall).not.toHaveProperty("include");
    expect(hydrationCall.select).not.toHaveProperty("bio");
    expect(hydrationCall.select).not.toHaveProperty("entries");
  });

  it("normalizes legacy pg sslmode=require/prefer/verify-ca to verify-full unless uselibpqcompat is set", () => {
    expect(
      normalizePostgresConnectionString(
        "postgresql://user:pass@ep-cool.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
      ),
    ).toBe(
      "postgresql://user:pass@ep-cool.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require",
    );

    expect(normalizePostgresConnectionString("postgres://u:p@host:5432/db?sslmode=prefer")).toBe(
      "postgres://u:p@host:5432/db?sslmode=verify-full",
    );

    expect(
      normalizePostgresConnectionString(
        "postgresql://u:p@host:5432/db?uselibpqcompat=true&sslmode=require",
      ),
    ).toBe("postgresql://u:p@host:5432/db?uselibpqcompat=true&sslmode=require");

    expect(normalizePostgresConnectionString("postgresql://u:p@host:5432/db?sslmode=disable")).toBe(
      "postgresql://u:p@host:5432/db?sslmode=disable",
    );
  });
});
