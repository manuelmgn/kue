import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildPushNotificationPayload,
  isValidPushEndpoint,
  parsePushDeviceLabel,
  resolveNotificationTargetUrl,
  urlBase64ToUint8Array,
} from "@/domain/push";
import { getDictionary } from "@/i18n/dictionaries";

describe("Web Push domain helpers (Android & iOS)", () => {
  it("validates public HTTPS push endpoints and rejects local/private SSRF targets", () => {
    expect(isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/abc123")).toBe(true);
    expect(isValidPushEndpoint("https://web.push.apple.com/QG123456789")).toBe(true);
    expect(isValidPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/xyz")).toBe(
      true,
    );

    expect(isValidPushEndpoint("http://fcm.googleapis.com/fcm/send/abc123")).toBe(false);
    expect(isValidPushEndpoint("https://localhost/push")).toBe(false);
    expect(isValidPushEndpoint("https://127.0.0.1/push")).toBe(false);
    expect(isValidPushEndpoint("https://192.168.1.25/push")).toBe(false);
    expect(isValidPushEndpoint("https://10.0.0.5/push")).toBe(false);
    expect(isValidPushEndpoint("https://user:pass@fcm.googleapis.com/push")).toBe(false);
    expect(isValidPushEndpoint("not-a-url")).toBe(false);
  });

  it("builds localized push payloads with Android monochrome badge icon and target URLs", () => {
    expect(existsSync(path.join(process.cwd(), "public/icons/badge-96.png"))).toBe(true);

    const esPayload = buildPushNotificationPayload({
      type: "FESTIVAL_LINEUP_UPDATED",
      editionId: "ed-1",
      badgeCount: 3,
      dict: getDictionary("es-ES"),
      payload: {
        festivalName: "Primavera Sound",
        festivalYear: 2026,
        festivalBrandSlug: "primavera-sound",
        festivalSlug: "primavera-sound-2026",
        addedCount: 4,
        updatedCount: 2,
      },
    });

    expect(esPayload.title).toBe("KUE · Primavera Sound 2026");
    expect(esPayload.body).toContain("+4");
    expect(esPayload.url).toBe("/festivals/primavera-sound/2026/cartel");
    expect(esPayload.tag).toBe("kue-lineup-ed-1");
    expect(esPayload.badgeCount).toBe(3);
    expect(esPayload.badge).toBe("/icons/badge-96.png?v=2");
    expect(esPayload.icon).toBe("/icons/icon-192.png?v=2");

    const glFriendPayload = buildPushNotificationPayload({
      type: "FRIEND_REQUEST_RECEIVED",
      dict: getDictionary("gl"),
      payload: { actorUsername: "ana" },
    });
    expect(glFriendPayload.url).toBe("/u/ana");
    expect(glFriendPayload.body).toContain("@ana");

    expect(resolveNotificationTargetUrl("FESTIVAL_METADATA_UPDATED", {})).toBe("/notifications");
  });

  it("parses human-readable device labels for iOS, Android, and desktop user agents", () => {
    expect(
      parsePushDeviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");

    expect(
      parsePushDeviceLabel(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Chrome");

    expect(parsePushDeviceLabel(null)).toBe("Dispositivo");
  });

  it("decodes URL-safe base64 VAPID keys into Uint8Array", () => {
    const encoded = "SGVsbG8tV29ybGRf"; // "Hello-World_" -> decodes to 9 bytes
    const bytes = urlBase64ToUint8Array(encoded);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);
  });
});
