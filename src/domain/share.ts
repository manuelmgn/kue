export type ShareOutcome = "shared" | "copied" | "cancelled" | "error";

export interface ShareRequest {
  title: string;
  text?: string;
  url: string;
}

export function toAbsoluteShareUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (typeof window === "undefined" || !window.location?.origin) {
    return trimmed;
  }
  try {
    const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    return new URL(path, window.location.origin).href;
  } catch {
    return trimmed;
  }
}

export function isShareAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false;
  }
  const clipboard =
    typeof navigator !== "undefined"
      ? (navigator as { clipboard?: { writeText?: (text: string) => Promise<void> } }).clipboard
      : undefined;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy execCommand path (older iOS/Android browsers).
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-1000px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy") === true;
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

/**
 * Opens the native share sheet when available and gracefully falls back to copying
 * the absolute URL. A user-cancelled share is reported as `"cancelled"` instead of
 * an error so the UI never shows a false failure.
 */
export async function shareOrCopyUrl(request: ShareRequest): Promise<ShareOutcome> {
  const url = toAbsoluteShareUrl(request.url);
  if (!url) {
    return "error";
  }

  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (nav && typeof nav.share === "function") {
    try {
      await nav.share({
        title: request.title,
        ...(request.text ? { text: request.text } : {}),
        url,
      });
      return "shared";
    } catch (error) {
      if (isShareAbortError(error)) {
        return "cancelled";
      }
      // NotAllowedError, DataError, etc. -> still try to copy the link.
    }
  }

  return (await copyTextToClipboard(url)) ? "copied" : "error";
}

export { copyTextToClipboard };
