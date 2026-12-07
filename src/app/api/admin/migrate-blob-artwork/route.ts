import { getDeadline } from "@vercel/functions";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth/dal";
import { isVercelBlobEnabled } from "@/server/media-storage";
import {
  countLegacyBlobArtwork,
  migrateLegacyBlobArtwork,
} from "@/server/sync/migrate-blob-artwork";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DEADLINE_SAFETY_MARGIN_MS = 20_000;
const FALLBACK_BATCH_BUDGET_MS = 220_000;

const migrateBatchRequestSchema = z.object({
  limit: z.number().int().min(1).max(80).default(30),
  dryRun: z.boolean().default(false),
  excludeArtistIds: z.array(z.string().min(1).max(128)).max(5_000).default([]),
  excludeAlbumIds: z.array(z.string().min(1).max(128)).max(5_000).default([]),
});

async function authorizeAdmin() {
  const user = await getCurrentUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (user.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user };
}

function computeSafeDeadlineMs(): number {
  const fallback = Date.now() + FALLBACK_BATCH_BUDGET_MS;
  try {
    const raw = getDeadline();
    if (typeof raw === "number" && Number.isFinite(raw) && raw > Date.now()) {
      return Math.min(fallback, raw - DEADLINE_SAFETY_MARGIN_MS);
    }
  } catch {
    // getDeadline() is only available inside Vercel Functions runtime
  }
  return fallback;
}

export async function GET(): Promise<NextResponse> {
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  const counts = await countLegacyBlobArtwork();
  return NextResponse.json(
    {
      counts,
      blobEnabled: isVercelBlobEnabled(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    rawBody = text.trim() ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ error: "JSON no válido" }, { status: 400 });
  }

  const parsed = migrateBatchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Parámetros no válidos" }, { status: 400 });
  }

  const { limit, dryRun, excludeArtistIds, excludeAlbumIds } = parsed.data;
  const result = await migrateLegacyBlobArtwork({
    limit,
    concurrency: 4,
    dryRun,
    excludeArtistIds,
    excludeAlbumIds,
    deadlineMs: computeSafeDeadlineMs(),
  });

  const nextExcludeArtistIds = Array.from(
    new Set([...excludeArtistIds, ...result.unresolvedArtistIds, ...result.erroredArtistIds]),
  );
  const nextExcludeAlbumIds = Array.from(
    new Set([...excludeAlbumIds, ...result.unresolvedAlbumIds, ...result.erroredAlbumIds]),
  );

  const [remaining, remainingActionable] = await Promise.all([
    countLegacyBlobArtwork(),
    countLegacyBlobArtwork({
      excludeArtistIds: nextExcludeArtistIds,
      excludeAlbumIds: nextExcludeAlbumIds,
    }),
  ]);

  if (!dryRun && result.blobsDeleted > 0) {
    revalidatePath("/admin");
    revalidatePath("/festivals", "layout");
    revalidatePath("/search");
    revalidatePath("/lineup");
  }

  return NextResponse.json(
    {
      result,
      remaining,
      remainingActionable,
      hasMore: remainingActionable.total > 0,
      blobEnabled: isVercelBlobEnabled(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
