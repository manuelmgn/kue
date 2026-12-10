import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuthorizeAdmin,
  mockGetDb,
  mockGetSyncQueue,
  mockRetryFailedArtists,
  mockRequeueArtistsWithoutPhoto,
} = vi.hoisted(() => ({
  mockAuthorizeAdmin: vi.fn(),
  mockGetDb: vi.fn(),
  mockGetSyncQueue: vi.fn(),
  mockRetryFailedArtists: vi.fn(),
  mockRequeueArtistsWithoutPhoto: vi.fn(),
}));

vi.mock("@/server/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/api-helpers")>()),
  authorizeAdmin: mockAuthorizeAdmin,
}));

vi.mock("@/server/db", () => ({
  getDb: mockGetDb,
}));

vi.mock("@/server/sync/queue", () => ({
  getSyncQueue: mockGetSyncQueue,
  recoverPendingArtists: vi.fn(),
  requeueArtistsWithoutPhoto: mockRequeueArtistsWithoutPhoto,
  retryFailedArtists: mockRetryFailedArtists,
}));

import { POST } from "@/app/api/sync/route";

describe("POST /api/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthorizeAdmin.mockResolvedValue({ user: { id: "admin_1", role: "ADMIN" } });
    mockGetDb.mockReturnValue({
      artist: {
        groupBy: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    });
    mockGetSyncQueue.mockReturnValue({ getStatus: () => ({ running: false }) });
    mockRetryFailedArtists.mockResolvedValue(0);
    mockRequeueArtistsWithoutPhoto.mockResolvedValue(0);
  });

  it("rejects malformed JSON without enqueueing retry work", async () => {
    const response = await POST(
      new Request("http://localhost/api/sync", {
        method: "POST",
        body: "{not json",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Cuerpo JSON no válido" });
    expect(mockRetryFailedArtists).not.toHaveBeenCalled();
    expect(mockRequeueArtistsWithoutPhoto).not.toHaveBeenCalled();
  });

  it("keeps an empty body as the explicit retry-failed default", async () => {
    const response = await POST(
      new Request("http://localhost/api/sync", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    expect(mockRetryFailedArtists).toHaveBeenCalledTimes(1);
    expect(mockRequeueArtistsWithoutPhoto).not.toHaveBeenCalled();
  });
});
