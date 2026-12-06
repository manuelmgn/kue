"use client";

type NavigatorWithPwa = Navigator & {
  standalone?: boolean;
};

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ reports Macintosh in userAgent with multi-touch support
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const nav = navigator as NavigatorWithPwa;
  if (nav.standalone === true) {
    return true;
  }
  return window.matchMedia?.("(display-mode: standalone)")?.matches ?? false;
}

export function isWebPushSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function syncAppBadge(unreadCount: number): void {
  if (typeof navigator === "undefined") {
    return;
  }
  try {
    if (unreadCount > 0 && typeof navigator.setAppBadge === "function") {
      void navigator.setAppBadge(unreadCount).catch(() => undefined);
    } else if (unreadCount <= 0 && typeof navigator.clearAppBadge === "function") {
      void navigator.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Ignore unsupported badge API errors
  }
}

export async function unsubscribeCurrentDevicePush(): Promise<void> {
  syncAppBadge(0);
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) {
      return;
    }
    const endpoint = subscription.endpoint;
    await fetch("/api/push/subscription", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => undefined);
    await subscription.unsubscribe().catch(() => undefined);
  } catch {
    // Best-effort cleanup on logout
  }
}
