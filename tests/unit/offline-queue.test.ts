import { describe, expect, it } from "vitest";
import {
  mergeOfflineMutation,
  type OfflineEntryMutation,
  resolveOfflineSyncReconciliation,
} from "@/domain/offline-queue";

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

  it("removes applied and permanent failures with sent timestamps while keeping retryable errors", () => {
    const sent: OfflineEntryMutation[] = [
      { entryId: "entry-ok", liveRating: 5, updatedAt: 100 },
      { entryId: "entry-domain-err", preRating: 3, updatedAt: 200 },
      { entryId: "entry-transient-err", liveNotes: "Great!", updatedAt: 300 },
    ];

    const reconciled = resolveOfflineSyncReconciliation(sent, {
      applied: ["entry-ok"],
      failed: [
        { entryId: "entry-domain-err", error: "Not found", retryable: false },
        { entryId: "entry-transient-err", error: "DB timeout", retryable: true },
      ],
    });

    expect(reconciled.appliedCount).toBe(1);
    expect(reconciled.permanentFailedCount).toBe(1);
    expect(reconciled.retryableFailedCount).toBe(1);
    expect(reconciled.removableTimestamps.get("entry-ok")).toBe(100);
    expect(reconciled.removableTimestamps.get("entry-domain-err")).toBe(200);
    expect(reconciled.removableTimestamps.has("entry-transient-err")).toBe(false);
  });
});
