import { NextResponse } from "next/server";
import { getServerDictionary } from "@/i18n/server";
import { NO_STORE_HEADERS } from "@/server/api-helpers";
import { getCurrentUser } from "@/server/auth/dal";
import { getTestPushRateLimiter } from "@/server/auth/rate-limit";
import { sendTestPushNotification } from "@/server/services/push";

export const dynamic = "force-dynamic";

export async function POST(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const testPushLimiter = getTestPushRateLimiter();
  const rateCheck = testPushLimiter.check(user.id);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "Demasiadas pruebas en poco tiempo. Espera un momento." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rateCheck.retryAfterSeconds),
        },
      },
    );
  }
  testPushLimiter.record(user.id);

  try {
    const { locale } = await getServerDictionary();
    const result = await sendTestPushNotification(user.id, { locale });
    return NextResponse.json({ ok: true, ...result }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("[KUE] Push test POST error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
