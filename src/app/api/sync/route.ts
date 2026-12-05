import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/dal";
import { getDb } from "@/server/db";
import {
  getSyncQueue,
  recoverPendingArtists,
  requeueArtistsWithoutPhoto,
  retryFailedArtists,
} from "@/server/sync/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function getSyncCounts() {
  const db = getDb();
  const [grouped, missingPhotos] = await Promise.all([
    db.artist.groupBy({
      by: ["syncStatus"],
      _count: { _all: true },
    }),
    db.artist.count({
      where: {
        imagePath: null,
        syncStatus: "SYNCED",
      },
    }),
  ]);

  const countOf = (status: string) =>
    grouped.find((group) => group.syncStatus === status)?._count._all ?? 0;

  const pending = countOf("PENDING");
  const syncing = countOf("SYNCING");
  const synced = countOf("SYNCED");
  const failed = countOf("FAILED");

  return {
    pending,
    syncing,
    synced,
    failed,
    missingPhotos,
    total: pending + syncing + synced + failed,
  };
}

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const queue = getSyncQueue();
    const counts = await getSyncCounts();

    if (
      user.role === "ADMIN" &&
      process.env.VERCEL &&
      !queue.getStatus().running &&
      (counts.pending > 0 || counts.syncing > 0)
    ) {
      await recoverPendingArtists(db, queue, { staleSyncingMinutes: 5 });
    }

    return NextResponse.json(
      {
        queue: queue.getStatus(),
        counts,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    console.error("[KUE] Sync status GET error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    let mode: "failed" | "missing-photos" = "failed";
    try {
      const body = (await request.json()) as { mode?: unknown };
      if (body?.mode === "missing-photos") {
        mode = "missing-photos";
      }
    } catch {
      // Empty or non-JSON body defaults to retrying failed artists
    }

    const db = getDb();
    const queue = getSyncQueue();
    const enqueued =
      mode === "missing-photos"
        ? await requeueArtistsWithoutPhoto(db, queue)
        : await retryFailedArtists(db, queue);
    const counts = await getSyncCounts();

    return NextResponse.json(
      {
        enqueued,
        queue: queue.getStatus(),
        counts,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    console.error("[KUE] Sync retry POST error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
