// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isShareAbortError, shareOrCopyUrl, toAbsoluteShareUrl } from "@/domain/share";

function setNavigatorValue(key: "share" | "clipboard", value: unknown) {
  Object.defineProperty(navigator, key, {
    configurable: true,
    value,
  });
}

function stubClipboard(writeText: (text: string) => Promise<void>) {
  setNavigatorValue("clipboard", { writeText });
}

afterEach(() => {
  vi.restoreAllMocks();
  setNavigatorValue("share", undefined);
  setNavigatorValue("clipboard", undefined);
});

describe("share helpers", () => {
  it("resolves relative paths against the current origin and keeps absolute URLs", () => {
    expect(toAbsoluteShareUrl("/u/ana")).toBe(`${window.location.origin}/u/ana`);
    expect(toAbsoluteShareUrl("festivals")).toBe(`${window.location.origin}/festivals`);
    expect(toAbsoluteShareUrl("https://kue.example/u/ana")).toBe("https://kue.example/u/ana");
    expect(toAbsoluteShareUrl("   ")).toBe("");
  });

  it("opens the native share sheet with absolute URLs", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const clipboard = vi.fn().mockRejectedValue(new Error("should not copy"));
    setNavigatorValue("share", share);
    stubClipboard(clipboard);

    const outcome = await shareOrCopyUrl({
      title: "KUE",
      text: "Mira el cartel",
      url: "/festivals/kue/2026/cartel",
    });

    expect(outcome).toBe("shared");
    expect(share).toHaveBeenCalledWith({
      title: "KUE",
      text: "Mira el cartel",
      url: `${window.location.origin}/festivals/kue/2026/cartel`,
    });
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("treats a user-cancelled share as cancelled instead of an error", async () => {
    const abort = Object.assign(new Error("Share canceled"), { name: "AbortError" });
    setNavigatorValue("share", vi.fn().mockRejectedValue(abort));
    const clipboard = vi.fn().mockResolvedValue(undefined);
    stubClipboard(clipboard);

    await expect(shareOrCopyUrl({ title: "KUE", url: "/festivals" })).resolves.toBe("cancelled");
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("falls back to the clipboard when the native share fails", async () => {
    const denied = Object.assign(new Error("Not allowed"), { name: "NotAllowedError" });
    setNavigatorValue("share", vi.fn().mockRejectedValue(denied));
    const clipboard = vi.fn().mockResolvedValue(undefined);
    stubClipboard(clipboard);

    const outcome = await shareOrCopyUrl({ title: "KUE", url: "/u/ana" });

    expect(outcome).toBe("copied");
    expect(clipboard).toHaveBeenCalledWith(`${window.location.origin}/u/ana`);
  });

  it("copies directly when the Web Share API is unavailable", async () => {
    const clipboard = vi.fn().mockResolvedValue(undefined);
    stubClipboard(clipboard);

    await expect(shareOrCopyUrl({ title: "KUE", url: "/festivals" })).resolves.toBe("copied");
    expect(clipboard).toHaveBeenCalledOnce();
  });

  it("reports an error when neither sharing nor copying is possible", async () => {
    const clipboard = vi.fn().mockRejectedValue(new Error("blocked"));
    stubClipboard(clipboard);
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: () => false,
    });

    await expect(shareOrCopyUrl({ title: "KUE", url: "/festivals" })).resolves.toBe("error");
  });

  it("rejects empty URLs without touching platform APIs", async () => {
    const share = vi.fn();
    setNavigatorValue("share", share);

    await expect(shareOrCopyUrl({ title: "KUE", url: "  " })).resolves.toBe("error");
    expect(share).not.toHaveBeenCalled();
  });

  it("detects AbortError across shapes", () => {
    expect(isShareAbortError({ name: "AbortError" })).toBe(true);
    expect(isShareAbortError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isShareAbortError(new Error("x"))).toBe(false);
    expect(isShareAbortError(null)).toBe(false);
    expect(isShareAbortError("AbortError")).toBe(false);
  });
});
