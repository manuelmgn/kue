import { timingSafeEqual } from "node:crypto";
import { handleSchedule } from "@vercel/schedules";
import { NextResponse } from "next/server";
import { cleanEnvString } from "@/server/env";
import { runSetReminders } from "@/server/services/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const vercelSchedulePost = handleSchedule(async (metadata) => {
  const result = await runSetReminders();

  console.info(
    JSON.stringify({
      event: "vercel_schedule_set_reminders",
      executionId: metadata.executionId,
      scheduledAt: metadata.scheduledAt.toISOString(),
      checkedEditions: result.checkedEditions,
      matchedEntries: result.matchedEntries,
      notified: result.notified,
      skipped: result.skipped,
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
