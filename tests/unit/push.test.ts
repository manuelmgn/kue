import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ICON_ASSET_VERSION } from "@/domain/manifest";
import {
  buildPushNotificationPayload,
  hashPushEndpoint,
  isGroupNotificationType,
  isReminderNotificationType,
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
    expect(esPayload.badge).toBe(`/icons/badge-96.png?v=${ICON_ASSET_VERSION}`);
    expect(esPayload.icon).toBe(`/icons/icon-192.png?v=${ICON_ASSET_VERSION}`);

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

  it("hashes endpoints to a stable, short SHA-256 fingerprint matching the server", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/device-endpoint-123";
    const expected = createHash("sha256").update(endpoint).digest("hex").slice(0, 16);

    await expect(hashPushEndpoint(endpoint)).resolves.toBe(expected);
    await expect(hashPushEndpoint(endpoint)).resolves.toBe(expected);
    await expect(hashPushEndpoint(`${endpoint}-other`)).resolves.not.toBe(expected);
  });

  it("adds contextual notification actions for group planning changes", () => {
    const comparisonPayload = buildPushNotificationPayload({
      type: "FESTIVAL_COMPARISON_UPDATED",
      editionId: "ed-2",
      dict: getDictionary("es-ES"),
      payload: {
        actorUsername: "ana",
        festivalName: "Sónar",
        festivalYear: 2026,
        festivalBrandSlug: "sonar",
        festivalSlug: "sonar-2026",
        comparisonId: "cmp-1",
        comparisonName: "Sónar top",
      },
    });

    expect(comparisonPayload.url).toBe(
      "/festivals/sonar/2026/comparativa?tab=comparison&comparison=cmp-1",
    );
    expect(comparisonPayload.tag).toBe("kue-comparison-cmp-1");
    expect(comparisonPayload.body).toContain("Sónar top");
    expect(comparisonPayload.actions).toEqual([
      { action: "open", title: "Ver comparativa" },
      { action: "dismiss", title: "Descartar" },
    ]);

    const agendaPayload = buildPushNotificationPayload({
      type: "JOINT_AGENDA_UPDATED",
      editionId: "ed-2",
      dict: getDictionary("gl"),
      payload: {
        actorUsername: "ana",
        festivalName: "Sónar",
        festivalYear: 2026,
        festivalBrandSlug: "sonar",
        festivalSlug: "sonar-2026",
        agendaId: "ag-1",
        agendaName: "Axenda do sábado",
      },
    });

    expect(agendaPayload.url).toBe("/festivals/sonar/2026/comparativa?tab=agenda&agenda=ag-1");
    expect(agendaPayload.tag).toBe("kue-agenda-ag-1");
    expect(agendaPayload.actions[0]?.title).toBe("Ver axenda");

    const reminderPayload = buildPushNotificationPayload({
      type: "SET_REMINDER",
      editionId: "ed-2",
      dict: getDictionary("pt-PT"),
      payload: {
        festivalName: "Sónar",
        festivalYear: 2026,
        festivalBrandSlug: "sonar",
        festivalSlug: "sonar-2026",
        entryId: "entry-9",
        entryLabel: "Caribou",
        setTime: "23:15",
        stage: "SonarLab",
      },
    });

    expect(reminderPayload.title).toBe("KUE · Caribou");
    expect(reminderPayload.url).toBe("/festivals/sonar/2026/agenda");
    expect(reminderPayload.body).toContain("23:15");
    expect(reminderPayload.body).toContain("SonarLab");
    expect(reminderPayload.tag).toBe("kue-reminder-entry-9");
    expect(reminderPayload.actions[0]?.title).toBe("Ver agenda");

    expect(isGroupNotificationType("JOINT_AGENDA_UPDATED")).toBe(true);
    expect(isGroupNotificationType("SET_REMINDER")).toBe(false);
    expect(isReminderNotificationType("SET_REMINDER")).toBe(true);
  });

  it("builds localized push payloads and target URLs for ADMIN_FEEDBACK_RECEIVED", () => {
    const bugPush = buildPushNotificationPayload({
      type: "ADMIN_FEEDBACK_RECEIVED",
      dict: getDictionary("es-ES"),
      payload: {
        actorUsername: "festival_fan",
        feedbackId: "fb_77",
        feedbackType: "BUG",
        feedbackTitle: "Error al guardar",
      },
      badgeCount: 3,
    });

    expect(bugPush.title).toBe("KUE · ERROR");
    expect(bugPush.body).toBe("@festival_fan reportó un error: «Error al guardar»");
    expect(bugPush.url).toBe("/admin?tab=feedback&feedback=fb_77");
    expect(bugPush.tag).toBe("kue-feedback-fb_77");
    expect(bugPush.badgeCount).toBe(3);
    expect(bugPush.actions[0]?.title).toBe("Abrir buzón");
  });
});
