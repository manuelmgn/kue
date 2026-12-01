import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { clearPlaceNameCache, getLocalizedPlaceName } from "@/server/clients/places";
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
});
