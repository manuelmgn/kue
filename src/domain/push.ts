import { festivalCartelPath } from "@/domain/festival-routes";
import type { NotificationPayload, NotificationType } from "@/domain/schemas";
import type { Dictionary } from "@/i18n/dictionaries";

const PRIVATE_IPV4_RE = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/;

/**
 * Validates that a Web Push subscription endpoint is a public HTTPS URL
 * (FCM on Android, Apple Push on iOS/Safari, Mozilla Autopush, WNS, etc.)
 * and blocks local/private network targets to prevent SSRF.
 */
export function isValidPushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length > 2048) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    PRIVATE_IPV4_RE.test(host) ||
    host.startsWith("[fc") ||
    host.startsWith("[fd") ||
    host.startsWith("[fe80:")
  ) {
    return false;
  }
  return host.includes(".");
}

export function resolveNotificationTargetUrl(
  type: NotificationType,
  payload: NotificationPayload,
): string {
  if (
    (type === "FRIEND_REQUEST_RECEIVED" || type === "FRIEND_REQUEST_ACCEPTED") &&
    payload.actorUsername
  ) {
    return `/u/${encodeURIComponent(payload.actorUsername)}`;
  }
  if (payload.festivalBrandSlug && payload.festivalYear) {
    return festivalCartelPath({
      brandSlug: payload.festivalBrandSlug,
      year: payload.festivalYear,
    });
  }
  if (payload.festivalSlug) {
    return `/lineup?festival=${encodeURIComponent(payload.festivalSlug)}`;
  }
  return "/notifications";
}

export interface PushNotificationWirePayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  type: NotificationType | "TEST";
  badgeCount?: number | undefined;
  icon: string;
  badge: string;
}

export function buildPushNotificationPayload(params: {
  type: NotificationType;
  payload: NotificationPayload;
  dict: Dictionary;
  editionId?: string | null | undefined;
  badgeCount?: number | undefined;
}): PushNotificationWirePayload {
  const { type, payload, dict, editionId, badgeCount } = params;
  const actor = payload.actorUsername ?? "user";
  const festLabel = payload.festivalName
    ? payload.festivalYear
      ? `${payload.festivalName} ${payload.festivalYear}`
      : payload.festivalName
    : "Festival";

  let title = "KUE";
  let body = "";
  let tag = `kue-${type.toLowerCase()}`;

  switch (type) {
    case "FRIEND_REQUEST_RECEIVED":
      title = `KUE · ${dict.notifications.tagFriendRequest}`;
      body = dict.notifications.friendRequestReceived(actor);
      tag = `kue-friend-req-${actor}`;
      break;
    case "FRIEND_REQUEST_ACCEPTED":
      title = `KUE · ${dict.notifications.tagFriendAccepted}`;
      body = dict.notifications.friendRequestAccepted(actor);
      tag = `kue-friend-acc-${actor}`;
      break;
    case "FESTIVAL_LINEUP_UPDATED":
      title = `KUE · ${festLabel}`;
      body = dict.notifications.festivalLineupUpdated(
        festLabel,
        payload.addedCount ?? 0,
        payload.updatedCount ?? 0,
      );
      tag = `kue-lineup-${editionId ?? payload.festivalSlug ?? "update"}`;
      break;
    case "FESTIVAL_METADATA_UPDATED":
      title = `KUE · ${festLabel}`;
      body = dict.notifications.festivalMetadataUpdated(festLabel);
      tag = `kue-meta-${editionId ?? payload.festivalSlug ?? "update"}`;
      break;
    case "FRIEND_JOINED_FESTIVAL":
      title = `KUE · ${festLabel}`;
      body = dict.notifications.friendJoinedFestival(actor, festLabel);
      tag = `kue-friend-fest-${editionId ?? payload.festivalSlug ?? actor}`;
      break;
  }

  return {
    title,
    body,
    url: resolveNotificationTargetUrl(type, payload),
    tag,
    type,
    badgeCount,
    icon: "/icons/icon-192.png?v=2",
    badge: "/icons/badge-96.png?v=2",
  };
}

export function isSocialNotificationType(type: NotificationType): boolean {
  return (
    type === "FRIEND_REQUEST_RECEIVED" ||
    type === "FRIEND_REQUEST_ACCEPTED" ||
    type === "FRIEND_JOINED_FESTIVAL"
  );
}

export function isLineupNotificationType(type: NotificationType): boolean {
  return type === "FESTIVAL_LINEUP_UPDATED" || type === "FESTIVAL_METADATA_UPDATED";
}

export function parsePushDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) {
    return "Dispositivo";
  }
  const ua = userAgent;
  let os = "Web";
  if (/iPhone/i.test(ua)) {
    os = "iPhone";
  } else if (/iPad/i.test(ua)) {
    os = "iPad";
  } else if (/Android/i.test(ua)) {
    os = "Android";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "macOS";
  } else if (/Windows/i.test(ua)) {
    os = "Windows";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
  }

  let browser = "";
  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = "Safari";
  }

  return browser ? `${os} · ${browser}` : os;
}

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array suitable for
 * PushManager.subscribe({ applicationServerKey }) on Android & iOS Safari.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll("-", "+").replaceAll("_", "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
