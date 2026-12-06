import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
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
    const result = await uploadArtistPhoto(id, buffer);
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
