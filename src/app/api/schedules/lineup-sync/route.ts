import { timingSafeEqual } from "node:crypto";
import { handleSchedule } from "@vercel/schedules";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { cleanEnvString } from "@/server/env";
import { runScheduledLineupSyncs } from "@/server/services/lineup-sync";
import { ensureBootstrapAdmin } from "@/server/services/users";
import { getSyncQueue, recoverPendingArtists } from "@/server/sync/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const vercelSchedulePost = handleSchedule(async (metadata) => {
  await ensureBootstrapAdmin().catch(() => undefined);

  const lineupResult = await runScheduledLineupSyncs();
  const queue = getSyncQueue();
  const recovered = await recoverPendingArtists(getDb(), queue, { staleSyncingMinutes: 5 });

  await queue.waitUntilIdle();

  console.info(
    JSON.stringify({
      event: "vercel_schedule_lineup_sync",
      executionId: metadata.executionId,
      scheduledAt: metadata.scheduledAt.toISOString(),
      checkedEditions: lineupResult.checked,
      failedEditions: lineupResult.failed,
      recoveredArtists: recovered,
    }),
  );
});

function hasValidCronSecret(request: Request): boolean {
  const secret = cleanEnvString(process.env.CRON_SECRET);
  if (!secret) {
    return false;
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim();
  if (!provided) {
    return false;
  }
  const expectedBuf = Buffer.from(secret, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.VERCEL !== "1" && !hasValidCronSecret(request)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  return vercelSchedulePost(request);
}
