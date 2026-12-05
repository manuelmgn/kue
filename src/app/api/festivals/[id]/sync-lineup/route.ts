import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { parseJsonObjectBody } from "@/server/api-helpers";
import { getCurrentUser } from "@/server/auth/dal";
import { checkFestivalLineupSync } from "@/server/services/lineup-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json(
      { ok: false, error: "Forbidden" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id) {
    return NextResponse.json(
      { ok: false, error: dict.common.invalidData },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let force = false;
  try {
    const body = await parseJsonObjectBody(request, { allowEmpty: true });
    force = body.force === true;
  } catch (error: unknown) {
    const message = error instanceof DomainError ? error.message : dict.common.invalidData;
    return NextResponse.json(
      { ok: false, error: message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await checkFestivalLineupSync(id, { force, actorUserId: user.id });
    return NextResponse.json(
      { ok: true, data: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const message =
      process.env.NODE_ENV === "production"
        ? dict.errors.importLineup
        : error instanceof Error
          ? error.message
          : dict.errors.importLineup;
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
