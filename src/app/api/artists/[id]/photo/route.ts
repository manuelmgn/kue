import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { authorizeAdmin, parseImageUploadFormData } from "@/server/api-helpers";
import { MAX_AVATAR_INPUT_BYTES } from "@/server/media-storage";
import { removeArtistPhoto, uploadArtistPhoto } from "@/server/services/artists";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function revalidateArtistMediaPaths() {
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/festivals", "layout");
  revalidatePath("/search");
  revalidatePath("/lineup");
  revalidatePath("/festival-mode");
  revalidatePath("/social");
}

export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 128) {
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
    const result = await uploadArtistPhoto(id, uploaded.buffer);
    revalidateArtistMediaPaths();
    return NextResponse.json({ imagePath: result.imagePath }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.common.unexpectedError }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  const auth = await authorizeAdmin();
  if (auth.error) {
    return auth.error;
  }

  const { dict } = await getServerDictionary();
  const { id } = await context.params;
  if (!id || id.length > 128) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  try {
    await removeArtistPhoto(id);
    revalidateArtistMediaPaths();
    return NextResponse.json({ imagePath: null }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.common.unexpectedError }, { status: 500 });
  }
}
