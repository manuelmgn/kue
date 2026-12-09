"use client";

import { clearPendingMutations } from "@/domain/offline-queue";

type NavigatorWithPwa = Navigator & {
  standalone?: boolean;
  install?: (options?: { manifest?: string; manifestId?: string }) => Promise<void>;
};

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

export function supportsWebInstallApi(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return typeof (navigator as NavigatorWithPwa).install === "function";
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredInstallPrompt;
}

export function setDeferredInstallPrompt(event: BeforeInstallPromptEvent | null): void {
  deferredInstallPrompt = event;
  for (const listener of installListeners) {
    listener();
  }
}

export function consumeDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  const current = deferredInstallPrompt;
  deferredInstallPrompt = null;
  for (const listener of installListeners) {
    listener();
  }
  return current;
}

export function subscribeInstallPromptChange(listener: () => void): () => void {
  installListeners.add(listener);
  return () => {
    installListeners.delete(listener);
  };
}

export async function triggerWebInstallApi(): Promise<void> {
  const nav = navigator as NavigatorWithPwa;
  if (typeof nav.install !== "function") {
    throw new Error("Web Install API not supported");
  }
  await nav.install();
}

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

export function isAndroidDevice(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /Android/i.test(navigator.userAgent ?? "");
}

export type PwaPlatform = "ios" | "android" | "desktop";

export function detectPwaPlatform(): PwaPlatform {
  if (isIosDevice()) {
    return "ios";
  }
  if (isAndroidDevice()) {
    return "android";
  }
  return "desktop";
}

export type IosBrowser = "safari" | "chrome" | "firefox" | "edge" | "opera" | "other";

/**
 * All iOS browsers share WebKit, but Apple only allows adding web apps to the
 * home screen from Safari. The UA token identifies the shell the user is in.
 */
export function detectIosBrowser(): IosBrowser {
  if (typeof navigator === "undefined") {
    return "safari";
  }
  const ua = navigator.userAgent ?? "";
  if (/CriOS/i.test(ua)) {
    return "chrome";
  }
  if (/FxiOS/i.test(ua)) {
    return "firefox";
  }
  if (/EdgiOS/i.test(ua)) {
    return "edge";
  }
  if (/OPiOS/i.test(ua)) {
    return "opera";
  }
  if (/Safari/i.test(ua)) {
    return "safari";
  }
  return "other";
}

/**
 * Copies text with the async Clipboard API and falls back to a hidden textarea
 * for older or non-secure contexts. Returns whether the copy succeeded.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy selection-based fallback.
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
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
  await clearPendingMutations().catch(() => undefined);
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith("kue-offline-festival:")) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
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
