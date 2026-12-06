import { describe, expect, it } from "vitest";
import { mergeOfflineMutation, type OfflineEntryMutation } from "@/domain/offline-queue";

describe("offline mutation queue", () => {
  it("creates a mutation from a patch when the entry is not queued yet", () => {
    const merged = mergeOfflineMutation(undefined, {
      entryId: "entry-1",
      liveRating: 4,
      updatedAt: 0,
    });

    expect(merged).toEqual({
      entryId: "entry-1",
      liveRating: 4,
      updatedAt: expect.any(Number),
    });
  });

  it("coalesces later patches and keeps untouched fields", () => {
    const current: OfflineEntryMutation = {
      entryId: "entry-1",
      preRating: 3,
      preNotes: "Good set",
      liveRating: 1,
      updatedAt: 1,
    };

    const merged = mergeOfflineMutation(current, {
      entryId: "entry-1",
      liveRating: 5,
      liveNotes: "Excellent live",
      updatedAt: 0,
    });

    expect(merged).toMatchObject({
      entryId: "entry-1",
      preRating: 3,
      preNotes: "Good set",
      liveRating: 5,
      liveNotes: "Excellent live",
    });
    expect(merged.updatedAt).toBeGreaterThan(current.updatedAt);
  });

  it("allows clearing a rating to null", () => {
    const merged = mergeOfflineMutation(
      { entryId: "entry-1", preRating: 4, updatedAt: 1 },
      { entryId: "entry-1", preRating: null, updatedAt: 0 },
    );

    expect(merged.preRating).toBeNull();
  });
});
