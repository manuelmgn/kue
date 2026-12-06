// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  isWakeLockSupported,
  readWakeLockPreference,
  WAKE_LOCK_STORAGE_KEY,
  writeWakeLockPreference,
} from "@/components/ui/useWakeLock";
import { buildIosSplashLinks, IOS_SPLASH_DEVICES, splashFilePath } from "@/domain/ios-splash";
import { DARK_THEME_COLOR, LIGHT_THEME_COLOR, resolveThemePreference } from "@/domain/theme";

describe("iOS standalone polish", () => {
  it("normalizes stored theme preferences", () => {
    expect(resolveThemePreference("dark")).toBe("dark");
    expect(resolveThemePreference("light")).toBe("light");
    expect(resolveThemePreference("system")).toBe("system");
    expect(resolveThemePreference(null)).toBe("system");
    expect(resolveThemePreference("sepia")).toBe("system");
  });

  it("keeps the theme colors aligned with the manifest palette", () => {
    expect(DARK_THEME_COLOR).toBe("#000000");
    expect(LIGHT_THEME_COLOR).toBe("#f4f4ef");
  });

  it("builds light and dark startup images for every device orientation", () => {
    const links = buildIosSplashLinks();
    expect(links).toHaveLength(IOS_SPLASH_DEVICES.length * 4);

    const first = IOS_SPLASH_DEVICES[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const portraitLight = links.find(
      (link) =>
        link.media.includes(`device-width: ${first.width}px`) &&
        link.media.includes("orientation: portrait") &&
        link.media.includes("prefers-color-scheme: light"),
    );
    expect(portraitLight?.href).toBe(
      splashFilePath("light", first.width * first.ratio, first.height * first.ratio),
    );

    const landscapeDark = links.find(
      (link) =>
        link.media.includes(`device-width: ${first.height}px`) &&
        link.media.includes("orientation: landscape") &&
        link.media.includes("prefers-color-scheme: dark"),
    );
    expect(landscapeDark?.href).toContain("/splash/dark-");
  });

  it("points every splash link to a local theme-specific asset", () => {
    for (const link of buildIosSplashLinks()) {
      expect(link.href.startsWith("/splash/light-") || link.href.startsWith("/splash/dark-")).toBe(
        true,
      );
      expect(link.media).toContain("-webkit-device-pixel-ratio");
    }
  });
});

describe("wake lock preference", () => {
  it("persists the toggle between sessions", () => {
    localStorage.clear();
    expect(readWakeLockPreference()).toBe(false);

    writeWakeLockPreference(true);
    expect(localStorage.getItem(WAKE_LOCK_STORAGE_KEY)).toBe("on");
    expect(readWakeLockPreference()).toBe(true);

    writeWakeLockPreference(false);
    expect(localStorage.getItem(WAKE_LOCK_STORAGE_KEY)).toBeNull();
    expect(readWakeLockPreference()).toBe(false);
  });

  it("reports unsupported environments cleanly", () => {
    expect(isWakeLockSupported()).toBe(false);
  });
});
