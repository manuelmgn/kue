import { handleSchedule } from "@vercel/schedules";
import { NextResponse } from "next/server";
import { hasValidCronSecret } from "@/server/api-helpers";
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

export async function POST(request: Request): Promise<Response> {
  if (process.env.VERCEL !== "1" && !hasValidCronSecret(request)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  return vercelSchedulePost(request);
}
