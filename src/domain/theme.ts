export type ThemePreference = "system" | "dark" | "light";

export const THEME_STORAGE_KEY = "kue-theme";
export const LIGHT_THEME_COLOR = "#f4f4ef";
export const DARK_THEME_COLOR = "#000000";

export function resolveSystemScheme(): "dark" | "light" {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveThemePreference(value: string | null): ThemePreference {
  return value === "dark" || value === "light" ? value : "system";
}

function createMeta(name: string, content: string, media?: string): HTMLMetaElement {
  const meta = document.createElement("meta");
  meta.name = name;
  meta.content = content;
  if (media) {
    meta.media = media;
  }
  return meta;
}

/**
 * Keeps a single `<meta name="theme-color">` without `media` when the user
 * forces light/dark, and restores the system light/dark pair otherwise.
 * This avoids iOS status-bar/theme-color mismatches when the OS scheme differs
 * from the in-app preference.
 */
export function syncThemeColorMeta(
  preference: ThemePreference,
  systemScheme: "dark" | "light",
): void {
  if (typeof document === "undefined") {
    return;
  }
  for (const meta of Array.from(
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
  )) {
    meta.remove();
  }

  if (preference === "system") {
    document.head.appendChild(
      createMeta("theme-color", LIGHT_THEME_COLOR, "(prefers-color-scheme: light)"),
    );
    document.head.appendChild(
      createMeta("theme-color", DARK_THEME_COLOR, "(prefers-color-scheme: dark)"),
    );
    return;
  }

  document.head.appendChild(
    createMeta("theme-color", preference === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR),
  );
  // Keep the resolved value available to callers that only need the color.
  void systemScheme;
}

/**
 * iOS reads `apple-mobile-web-app-status-bar-style` independently from
 * `theme-color`; keep it aligned with the effective app theme.
 */
export function syncAppleStatusBarStyle(
  preference: ThemePreference,
  systemScheme: "dark" | "light",
): void {
  if (typeof document === "undefined") {
    return;
  }
  const resolved = preference === "system" ? systemScheme : preference;
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  if (!meta) {
    meta = createMeta("apple-mobile-web-app-status-bar-style", "default");
    document.head.appendChild(meta);
  }
  meta.content = resolved === "dark" ? "black" : "default";
}
