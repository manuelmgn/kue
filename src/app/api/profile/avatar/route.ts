import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
import { extractClientIp } from "@/server/auth/rate-limit";
import { MAX_AVATAR_INPUT_BYTES } from "@/server/media-storage";
import { removeOwnAvatar, uploadOwnAvatar } from "@/server/services/profile";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { dict } = await getServerDictionary();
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
  if (!(file instanceof File)) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: dict.common.invalidData }, { status: 400 });
  }

  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    return NextResponse.json({ error: dict.profile.avatarTooLargeError }, { status: 413 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const ipAddress = extractClientIp(request.headers);
    const result = await uploadOwnAvatar(user.id, buffer, { ipAddress });

    revalidatePath("/", "layout");
    revalidatePath("/settings");
    revalidatePath("/social");
    revalidatePath(`/u/${encodeURIComponent(user.username)}`);

    return NextResponse.json({ avatarPath: result.avatarPath }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.errors.avatarUpload }, { status: 500 });
  }
}

export async function DELETE(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { dict } = await getServerDictionary();
  try {
    await removeOwnAvatar(user.id);
    revalidatePath("/", "layout");
    revalidatePath("/settings");
    revalidatePath("/social");
    revalidatePath(`/u/${encodeURIComponent(user.username)}`);
    return NextResponse.json({ avatarPath: null }, { status: 200 });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: dict.errors.avatarUpload }, { status: 500 });
  }
}
