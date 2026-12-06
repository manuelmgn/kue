import { type NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError } from "@/domain/errors";
import { getCurrentUser } from "@/server/auth/dal";
import {
  getUserPushStatus,
  removePushSubscription,
  updatePushPreferences,
  upsertPushSubscription,
} from "@/server/services/push";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const status = await getUserPushStatus(user.id);
    return NextResponse.json(status, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("[KUE] Push subscription GET error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const body = await request.json();
    const userAgent = request.headers.get("user-agent");
    const device = await upsertPushSubscription(user.id, body, { userAgent });
    return NextResponse.json({ ok: true, device }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ZodError || error instanceof DomainError) {
      return NextResponse.json(
        { error: error instanceof DomainError ? error.message : "Suscripción push no válida" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("[KUE] Push subscription POST error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const body = await request.json();
    const preferences = await updatePushPreferences(user.id, body);
    return NextResponse.json({ ok: true, preferences }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ZodError || error instanceof DomainError) {
      return NextResponse.json(
        { error: error instanceof DomainError ? error.message : "Preferencias no válidas" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("[KUE] Push preferences PATCH error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const body = await request.json();
    const removed = await removePushSubscription(user.id, body);
    return NextResponse.json({ ok: true, removed }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ZodError || error instanceof DomainError) {
      return NextResponse.json(
        { error: error instanceof DomainError ? error.message : "Solicitud no válida" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("[KUE] Push subscription DELETE error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
