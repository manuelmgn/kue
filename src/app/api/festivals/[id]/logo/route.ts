import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError, ForbiddenError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { authorizeAdmin, parseImageUploadFormData } from "@/server/api-helpers";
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
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  const uploaded = await parseImageUploadFormData(request, {
    maxBytes: MAX_AVATAR_INPUT_BYTES,
    invalidDataError: dict.common.invalidData,
    tooLargeError: dict.profile.avatarTooLargeError,
  });
  if (uploaded.error) {
    return uploaded.error;
  }

  try {
    const result = await uploadFestivalLogo(id, uploaded.buffer, auth.user.id);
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
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  try {
    await removeFestivalLogo(id, auth.user.id);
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
