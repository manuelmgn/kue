import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
import { MAX_AVATAR_INPUT_BYTES } from "@/server/media-storage";
import { removeFestivalLogo, uploadFestivalLogo } from "@/server/services/festivals";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function revalidateFestivalMediaPaths() {
  revalidatePath("/", "layout");
  revalidatePath("/");
  revalidatePath("/festivals", "layout");
  revalidatePath("/festivals");
  revalidatePath("/admin");
}

export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(contentLength) && contentLength > MAX_AVATAR_INPUT_BYTES + 128 * 1024) {
    return NextResponse.json({ error: dict.profile.avatarTooLargeError }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    return NextResponse.json({ error: dict.profile.avatarTooLargeError }, { status: 413 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await uploadFestivalLogo(id, buffer, user.id);
    revalidateFestivalMediaPaths();
    return NextResponse.json({ logoPath: result.logoPath }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.errors.updateFestival }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  try {
    await removeFestivalLogo(id, user.id);
    revalidateFestivalMediaPaths();
    return NextResponse.json({ logoPath: null }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.errors.updateFestival }, { status: 500 });
  }
}
