import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { getVercelBlobAccess, isVercelBlobEnabled } from "@/server/media-storage";

export const dynamic = "force-dynamic";

const HEALTH_CACHE_TTL_MS = 5_000;
let lastHealthyAt = 0;
let lastHealthyTimestamp = "";

function getStorageStatus() {
  const blobEnabled = isVercelBlobEnabled();
  return {
    storage: blobEnabled ? "vercel-blob" : "local",
    ...(blobEnabled ? { blobAccess: getVercelBlobAccess() } : {}),
  };
}

export async function GET(): Promise<NextResponse> {
  const now = Date.now();
  const storageInfo = getStorageStatus();
  if (lastHealthyAt > 0 && now - lastHealthyAt < HEALTH_CACHE_TTL_MS) {
    return NextResponse.json(
      {
        status: "ok",
        database: "connected",
        ...storageInfo,
        timestamp: lastHealthyTimestamp,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const db = getDb();
    await db.$queryRaw`SELECT 1`;
    const timestamp = new Date(now).toISOString();
    lastHealthyAt = now;
    lastHealthyTimestamp = timestamp;
    return NextResponse.json(
      {
        status: "ok",
        database: "connected",
        ...storageInfo,
        timestamp,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    lastHealthyAt = 0;
    console.error("[KUE] Health check DB error:", error);
    const message =
      process.env.NODE_ENV === "production"
        ? "Database unavailable"
        : error instanceof Error
          ? error.message
          : "Unknown database error";
    return NextResponse.json(
      {
        status: "error",
        database: "disconnected",
        ...storageInfo,
        error: message,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
