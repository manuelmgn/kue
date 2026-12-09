import { NextResponse } from "next/server";
import type { ResolvableMusicPlatform } from "@/domain/external-links";
import { getCurrentUser } from "@/server/auth/dal";
import { resolveExternalMusicLink } from "@/server/clients/music-links";

export const dynamic = "force-dynamic";

const VALID_PLATFORMS = new Set<ResolvableMusicPlatform>(["apple", "spotify", "qobuz", "amazon"]);

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const platform = url.searchParams.get("platform")?.trim() as ResolvableMusicPlatform | undefined;
  const kind = url.searchParams.get("kind") === "album" ? "album" : "artist";
  const artist = url.searchParams.get("artist")?.trim().slice(0, 200) ?? "";
  const album = url.searchParams.get("album")?.trim().slice(0, 200) ?? "";
  const mbid = url.searchParams.get("mbid")?.trim().slice(0, 64) ?? "";
  const albumMbid = url.searchParams.get("albumMbid")?.trim().slice(0, 64) ?? "";

  if (!platform || !VALID_PLATFORMS.has(platform) || !artist) {
    return NextResponse.json({ error: "Invalid music link parameters" }, { status: 400 });
  }

  const target = await resolveExternalMusicLink({
    platform,
    kind,
    artistName: artist,
    albumTitle: kind === "album" ? album : undefined,
    mbid: mbid || undefined,
    albumMbid: kind === "album" && albumMbid ? albumMbid : undefined,
  });

  return NextResponse.redirect(target, {
    status: 302,
    headers: {
      "Cache-Control": "private, max-age=86400",
    },
  });
}
