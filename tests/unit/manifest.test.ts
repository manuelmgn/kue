import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/manifest.webmanifest/route";
import { buildManifest } from "@/domain/manifest";

describe("PWA manifest (iOS & Android)", () => {
  it("exposes standalone metadata, maskable + standard PNG icons, and Android shortcuts", () => {
    const data = buildManifest();

    expect(data.id).toBe("/");
    expect(data.start_url).toBe("/");
    expect(data.scope).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.orientation).toBe("any");
    expect(data.dir).toBe("ltr");
    expect(data.prefer_related_applications).toBe(false);

    const icons = data.icons ?? [];
    expect(icons.length).toBeGreaterThanOrEqual(4);
    expect(icons.every((i) => i.type === "image/png")).toBe(true);
    expect(icons.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "192x192" && i.purpose === "maskable")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);

    for (const icon of icons) {
      const relativePath = icon.src.split("?")[0]?.replace(/^\//, "") ?? "";
      expect(existsSync(path.join(process.cwd(), "public", relativePath))).toBe(true);
    }

    const shortcuts = data.shortcuts ?? [];
    expect(shortcuts.map((s) => s.url)).toEqual(["/lineup", "/festival-mode", "/festivals"]);

    const shortcutIconSources = shortcuts.map((shortcut) => shortcut.icons?.[0]?.src ?? "");
    expect(shortcutIconSources).toEqual([
      expect.stringContaining("/icons/shortcut-lineup-192.png"),
      expect.stringContaining("/icons/shortcut-agenda-192.png"),
      expect.stringContaining("/icons/shortcut-festivals-192.png"),
    ]);
    expect(new Set(shortcutIconSources).size).toBe(3);
    for (const src of shortcutIconSources) {
      const relativePath = src.split("?")[0]?.replace(/^\//, "") ?? "";
      expect(existsSync(path.join(process.cwd(), "public", relativePath))).toBe(true);
    }
  });

  it("registers the Android share target against /import", () => {
    const data = buildManifest();

    expect(data.share_target).toEqual({
      action: "/import",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    });
  });

  it("serves /manifest.webmanifest with the manifest content type", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/manifest+json");
    const json = await response.json();
    expect(json.name).toBe("KUE");
    expect(json.icons).toHaveLength(4);
  });
});
