"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, type Locale, normalizeLocale } from "@/i18n/config";
import { getCurrentUser } from "@/server/auth/dal";
import { shouldUseSecureCookie } from "@/server/auth/session";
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
