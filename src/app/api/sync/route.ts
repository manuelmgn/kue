import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/dal";
import { getDb } from "@/server/db";
import { getSyncQueue, recoverPendingArtists, retryFailedArtists } from "@/server/sync/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const queue = getSyncQueue();

    const grouped = await db.artist.groupBy({
      by: ["syncStatus"],
      _count: { _all: true },
    });
    const countOf = (status: string) =>
      grouped.find((group) => group.syncStatus === status)?._count._all ?? 0;

    const pending = countOf("PENDING");
    const syncing = countOf("SYNCING");
    const synced = countOf("SYNCED");
    const failed = countOf("FAILED");

    if (
      user.role === "ADMIN" &&
      process.env.VERCEL &&
      !queue.getStatus().running &&
      (pending > 0 || syncing > 0)
    ) {
      await recoverPendingArtists(db, queue, { staleSyncingMinutes: 5 });
    }

    return NextResponse.json(
      {
        queue: queue.getStatus(),
        counts: {
          pending,
          syncing,
          synced,
          failed,
          total: pending + syncing + synced + failed,
        },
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

export async function POST(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const queue = getSyncQueue();
    const enqueued = await retryFailedArtists(getDb(), queue);

    return NextResponse.json(
      {
        enqueued,
        queue: queue.getStatus(),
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
