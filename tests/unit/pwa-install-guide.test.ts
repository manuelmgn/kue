// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  detectIosBrowser,
  detectPwaPlatform,
  isAndroidDevice,
} from "@/domain/pwa-client";

const ORIGINAL_USER_AGENT = navigator.userAgent;

const IOS_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IOS_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1";
const IOS_FIREFOX_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/605.1.15";
const IOS_EDGE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/122.0 Mobile/15E148 Safari/605.1.15";
const ANDROID_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";
const IPADOS_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

function setUserAgent(value: string) {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value });
}

function setMaxTouchPoints(value: number) {
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value });
}

afterEach(() => {
  setUserAgent(ORIGINAL_USER_AGENT);
  setMaxTouchPoints(0);
  Reflect.deleteProperty(navigator as Navigator & { clipboard?: unknown }, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
});

describe("PWA platform detection", () => {
  it("detects iPhone Safari as an iOS device with the Safari shell", () => {
    setUserAgent(IOS_SAFARI_UA);

    expect(detectPwaPlatform()).toBe("ios");
    expect(detectIosBrowser()).toBe("safari");
    expect(isAndroidDevice()).toBe(false);
  });

  it("distinguishes the browser shell used on iOS", () => {
    setUserAgent(IOS_CHROME_UA);
    expect(detectIosBrowser()).toBe("chrome");

    setUserAgent(IOS_FIREFOX_UA);
    expect(detectIosBrowser()).toBe("firefox");

    setUserAgent(IOS_EDGE_UA);
    expect(detectIosBrowser()).toBe("edge");

    setUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/312.0 Mobile/15E148 Safari/604.1",
    );
    expect(detectIosBrowser()).toBe("other");

    setUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0",
    );
    expect(detectIosBrowser()).toBe("other");
  });

  it("detects iPadOS when it identifies as macOS with touch support", () => {
    setUserAgent(IPADOS_DESKTOP_UA);
    setMaxTouchPoints(5);

    expect(detectPwaPlatform()).toBe("ios");
  });

  it("detects Android and desktop devices", () => {
    setUserAgent(ANDROID_CHROME_UA);
    expect(detectPwaPlatform()).toBe("android");
    expect(isAndroidDevice()).toBe(true);

    setUserAgent(DESKTOP_CHROME_UA);
    expect(detectPwaPlatform()).toBe("desktop");
    expect(isAndroidDevice()).toBe(false);
  });
});

describe("copyTextToClipboard", () => {
  it("uses the async Clipboard API when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    await expect(copyTextToClipboard("https://kue.example/")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("https://kue.example/");
  });

  it("falls back to a hidden textarea when the Clipboard API is missing", async () => {
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { configurable: true, value: execCommand });

    await expect(copyTextToClipboard("https://kue.example/")).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("reports failure when no copy mechanism is available", async () => {
    await expect(copyTextToClipboard("https://kue.example/")).resolves.toBe(false);
  });
});
