import type { MetadataRoute } from "next";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export const ICON_ASSET_VERSION = "2";

export function buildManifest(): MetadataRoute.Manifest {
  const dict = getDictionary(DEFAULT_LOCALE);
  const v = ICON_ASSET_VERSION;

  return {
    id: "/",
    name: "KUE",
    short_name: "KUE",
    description: dict.meta.description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#000000",
    theme_color: "#000000",
    lang: DEFAULT_LOCALE,
    dir: "ltr",
    categories: ["music", "entertainment"],
    prefer_related_applications: false,
    share_target: {
      action: "/import",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: {
        title: "title",
        text: "text",
        url: "url",
      },
    },
    icons: [
      {
        src: `/icons/icon-192.png?v=${v}`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `/icons/icon-512.png?v=${v}`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `/icons/icon-maskable-192.png?v=${v}`,
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: `/icons/icon-maskable-512.png?v=${v}`,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: dict.nav.lineup,
        short_name: dict.nav.lineup,
        url: "/lineup",
        icons: [
          { src: `/icons/shortcut-lineup-192.png?v=${v}`, sizes: "192x192", type: "image/png" },
        ],
      },
      {
        name: dict.nav.festivalMode,
        short_name: dict.nav.festivalMode,
        url: "/festival-mode",
        icons: [
          { src: `/icons/shortcut-agenda-192.png?v=${v}`, sizes: "192x192", type: "image/png" },
        ],
      },
      {
        name: dict.nav.festivals,
        short_name: dict.nav.festivals,
        url: "/festivals",
        icons: [
          { src: `/icons/shortcut-festivals-192.png?v=${v}`, sizes: "192x192", type: "image/png" },
        ],
      },
    ],
  };
}
