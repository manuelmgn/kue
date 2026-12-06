import devices from "@/domain/ios-splash-devices.json";

export interface IosSplashDevice {
  name: string;
  width: number;
  height: number;
  ratio: number;
}

export interface IosSplashLink {
  href: string;
  media: string;
}

export const IOS_SPLASH_DEVICES: IosSplashDevice[] = devices;
export const SPLASH_ASSET_VERSION = "1";
export const SPLASH_THEMES = ["light", "dark"] as const;

export type SplashTheme = (typeof SPLASH_THEMES)[number];

export function splashFileName(theme: SplashTheme, width: number, height: number): string {
  return `${theme}-${width}x${height}.png`;
}

export function splashFilePath(theme: SplashTheme, width: number, height: number): string {
  return `/splash/${splashFileName(theme, width, height)}?v=${SPLASH_ASSET_VERSION}`;
}

/**
 * Builds the `<link rel="apple-touch-startup-image">` tags for every known
 * iPhone/iPad size in portrait and landscape, for light and dark schemes.
 */
export function buildIosSplashLinks(): IosSplashLink[] {
  const links: IosSplashLink[] = [];
  for (const device of IOS_SPLASH_DEVICES) {
    const portraitWidth = device.width * device.ratio;
    const portraitHeight = device.height * device.ratio;
    for (const theme of SPLASH_THEMES) {
      const scheme = `(prefers-color-scheme: ${theme})`;
      links.push({
        href: splashFilePath(theme, portraitWidth, portraitHeight),
        media: `(device-width: ${device.width}px) and (device-height: ${device.height}px) and (-webkit-device-pixel-ratio: ${device.ratio}) and (orientation: portrait) and ${scheme}`,
      });
      links.push({
        href: splashFilePath(theme, portraitHeight, portraitWidth),
        media: `(device-width: ${device.height}px) and (device-height: ${device.width}px) and (-webkit-device-pixel-ratio: ${device.ratio}) and (orientation: landscape) and ${scheme}`,
      });
    }
  }
  return links;
}
