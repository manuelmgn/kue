import { NextResponse } from "next/server";
import { buildManifest } from "@/domain/manifest";

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(buildManifest(), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}

