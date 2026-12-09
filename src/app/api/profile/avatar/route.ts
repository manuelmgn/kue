import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { parseImageUploadFormData } from "@/server/api-helpers";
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
  const uploaded = await parseImageUploadFormData(request, {
    maxBytes: MAX_AVATAR_INPUT_BYTES,
    invalidDataError: dict.common.invalidData,
    tooLargeError: dict.profile.avatarTooLargeError,
  });
  if (uploaded.error) {
    return uploaded.error;
  }

  try {
    const ipAddress = extractClientIp(request.headers);
    const result = await uploadOwnAvatar(user.id, uploaded.buffer, { ipAddress });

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
