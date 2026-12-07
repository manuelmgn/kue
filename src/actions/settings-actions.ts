"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { type ActionResult, runAction } from "@/actions/result";
import type { MusicServiceId, UpdateMusicServicesInput } from "@/domain/music-services";
import { LOCALE_COOKIE_NAME, type Locale, normalizeLocale } from "@/i18n/config";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser, requireActionUser } from "@/server/auth/dal";
import { shouldUseSecureCookie } from "@/server/auth/session";
import { updateUserMusicServices } from "@/server/services/music-services";
import { updatePushSubscriptionLocale } from "@/server/services/push";

export async function setLocaleAction(rawLocale: string): Promise<{ locale: Locale }> {
  const locale = normalizeLocale(rawLocale);
  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
  });
  const currentUser = await getCurrentUser().catch(() => null);
  if (currentUser) {
    await updatePushSubscriptionLocale(currentUser.id, locale).catch(() => undefined);
  }
  revalidatePath("/", "layout");
  return { locale };
}

export async function updateMusicServicesAction(
  input: UpdateMusicServicesInput,
): Promise<ActionResult<{ services: MusicServiceId[] }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const services = await updateUserMusicServices(user.id, input);
    revalidatePath("/", "layout");
    revalidatePath("/settings");
    return { services };
  }, dict.common.unexpectedError);
}
