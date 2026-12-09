import {
  festivalAgendaPath,
  festivalCartelPath,
  festivalComparisonPath,
} from "@/domain/festival-routes";
import { ICON_ASSET_VERSION } from "@/domain/manifest";
import type { NotificationPayload, NotificationType } from "@/domain/schemas";
import type { Dictionary } from "@/i18n/dictionaries";

const PRIVATE_IPV4_RE =
  /^(127\.|10\.|0\.|100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|198\.(18|19)\.)/;

/**
 * Validates that a Web Push subscription endpoint is a public HTTPS URL
 * (FCM on Android, Apple Push on iOS/Safari, Mozilla Autopush, WNS, etc.)
 * and blocks local/private network targets and non-standard ports to prevent SSRF.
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
  if (parsed.port !== "" && parsed.port !== "443") {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host === "::" ||
    host === "[::]" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    PRIVATE_IPV4_RE.test(host) ||
    host.startsWith("[::ffff:") ||
    host.startsWith("[fc") ||
    host.startsWith("[fd") ||
    host.startsWith("[fe80:") ||
    host.startsWith("[ff")
  ) {
    return false;
  }
  return host.includes(".");
}

export function resolveNotificationTargetUrl(
  type: NotificationType,
  payload: NotificationPayload,
): string {
  if (type === "ADMIN_FEEDBACK_RECEIVED") {
    return payload.feedbackId
      ? `/admin?tab=feedback&feedback=${encodeURIComponent(payload.feedbackId)}`
      : "/admin?tab=feedback";
  }
  if (
    (type === "FRIEND_REQUEST_RECEIVED" || type === "FRIEND_REQUEST_ACCEPTED") &&
    payload.actorUsername
  ) {
    return `/u/${encodeURIComponent(payload.actorUsername)}`;
  }
  if (type === "FESTIVAL_COMPARISON_UPDATED" && payload.festivalBrandSlug && payload.festivalYear) {
    return festivalComparisonPath(
      { brandSlug: payload.festivalBrandSlug, year: payload.festivalYear },
      { tab: "comparison", comparison: payload.comparisonId },
    );
  }
  if (type === "JOINT_AGENDA_UPDATED" && payload.festivalBrandSlug && payload.festivalYear) {
    return festivalComparisonPath(
      { brandSlug: payload.festivalBrandSlug, year: payload.festivalYear },
      { tab: "agenda", agenda: payload.agendaId },
    );
  }
  if (type === "SET_REMINDER" && payload.festivalBrandSlug && payload.festivalYear) {
    return festivalAgendaPath({
      brandSlug: payload.festivalBrandSlug,
      year: payload.festivalYear,
    });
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

export interface PushNotificationAction {
  action: string;
  title: string;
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
  actions: PushNotificationAction[];
}

function buildNotificationActions(
  type: NotificationType,
  dict: Dictionary,
): PushNotificationAction[] {
  let openTitle = dict.push.actionOpenFestival;
  if (type === "FRIEND_REQUEST_RECEIVED" || type === "FRIEND_REQUEST_ACCEPTED") {
    openTitle = dict.push.actionOpenProfile;
  } else if (type === "FESTIVAL_COMPARISON_UPDATED") {
    openTitle = dict.push.actionOpenComparison;
  } else if (type === "JOINT_AGENDA_UPDATED" || type === "SET_REMINDER") {
    openTitle = dict.push.actionOpenAgenda;
  } else if (type === "ADMIN_FEEDBACK_RECEIVED") {
    openTitle = dict.push.actionOpenAdmin;
  }
  return [
    { action: "open", title: openTitle },
    { action: "dismiss", title: dict.push.actionDismiss },
  ];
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
    case "FESTIVAL_COMPARISON_UPDATED": {
      const comparisonName = payload.comparisonName ?? festLabel;
      title = `KUE · ${dict.notifications.tagComparison}`;
      body = dict.notifications.festivalComparisonUpdated(actor, comparisonName, festLabel);
      tag = `kue-comparison-${payload.comparisonId ?? editionId ?? "update"}`;
      break;
    }
    case "JOINT_AGENDA_UPDATED": {
      const agendaName = payload.agendaName ?? festLabel;
      title = `KUE · ${dict.notifications.tagJointAgenda}`;
      body = dict.notifications.jointAgendaUpdated(actor, agendaName, festLabel);
      tag = `kue-agenda-${payload.agendaId ?? editionId ?? "update"}`;
      break;
    }
    case "SET_REMINDER": {
      const entryLabel = payload.entryLabel ?? festLabel;
      const setTime = payload.setTime ?? "";
      const stage = payload.stage ?? "";
      title = `KUE · ${entryLabel}`;
      body = dict.notifications.setReminder(entryLabel, setTime, stage);
      tag = `kue-reminder-${payload.entryId ?? editionId ?? "set"}`;
      break;
    }
    case "ADMIN_FEEDBACK_RECEIVED": {
      const feedbackType = payload.feedbackType ?? "SUGGESTION";
      const feedbackTitle = payload.feedbackTitle ?? "";
      title = `KUE · ${
        feedbackType === "BUG"
          ? dict.notifications.tagFeedbackBug
          : dict.notifications.tagFeedbackSuggestion
      }`;
      body = dict.notifications.adminFeedbackReceived(actor, feedbackType, feedbackTitle);
      tag = `kue-feedback-${payload.feedbackId ?? "new"}`;
      break;
    }
  }

  return {
    title,
    body,
    url: resolveNotificationTargetUrl(type, payload),
    tag,
    type,
    badgeCount,
    icon: `/icons/icon-192.png?v=${ICON_ASSET_VERSION}`,
    badge: `/icons/badge-96.png?v=${ICON_ASSET_VERSION}`,
    actions: buildNotificationActions(type, dict),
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

export function isGroupNotificationType(type: NotificationType): boolean {
  return type === "FESTIVAL_COMPARISON_UPDATED" || type === "JOINT_AGENDA_UPDATED";
}

export function isReminderNotificationType(type: NotificationType): boolean {
  return type === "SET_REMINDER";
}

/**
 * Returns a short, non-reversible fingerprint of a push endpoint so the client
 * can flag the subscription it is currently using as "this device" without
 * exposing the full endpoint to every API consumer.
 */
export async function hashPushEndpoint(endpoint: string): Promise<string> {
  const bytes = new TextEncoder().encode(endpoint);
  const subtle =
    typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle
      ? globalThis.crypto.subtle
      : null;
  if (subtle) {
    try {
      const digest = await subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 16);
    } catch {
      // Fall through to the deterministic non-crypto hash for non-secure contexts
    }
  }
  let hash = 5381;
  for (const byte of bytes) {
    hash = ((hash << 5) + hash + byte) >>> 0;
  }
  return hash.toString(16).padStart(8, "0").repeat(2);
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
