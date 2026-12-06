#!/usr/bin/env node
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "public", "splash");
const DEVICES_FILE = path.join(ROOT, "src", "domain", "ios-splash-devices.json");

const MARK_PATH =
  "M247.6 257.91 L247.6 236.52 L468 378.23 L325.9 378.23 L138.73 248.36 L311.39 133.77 L447.37 133.77 Z M44 133.77 L139.5 133.77 L139.5 378.23 L44 378.23 Z";

const THEMES = {
  light: {
    background: "#f4f4ef",
    tile: "#000000",
    mark: "#CCFF00",
    wordmark: "#000000",
  },
  dark: {
    background: "#000000",
    tile: "#CCFF00",
    mark: "#000000",
    wordmark: "#CCFF00",
  },
};

function buildSvg(width, height, theme) {
  const palette = THEMES[theme];
  const tile = Math.round(Math.min(width, height) * 0.22);
  const scale = tile / 512;
  const x = (width - tile) / 2;
  const y = (height - tile) / 2;
  const fontSize = Math.round(tile * 0.16);
  const wordmarkY = y + tile + Math.round(tile * 0.3);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${palette.background}"/>
  <g transform="translate(${x} ${y}) scale(${scale})">
    <rect width="512" height="512" fill="${palette.tile}"/>
    <path d="${MARK_PATH}" fill="${palette.mark}"/>
  </g>
  <text x="${width / 2}" y="${wordmarkY}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="${Math.round(fontSize * 0.22)}" fill="${palette.wordmark}">KUE</text>
</svg>`;
}

async function main() {
  const devices = JSON.parse(await readFile(DEVICES_FILE, "utf8"));
  await mkdir(OUTPUT_DIR, { recursive: true });

  const written = new Set();
  for (const device of devices) {
    const portraitWidth = device.width * device.ratio;
    const portraitHeight = device.height * device.ratio;
    const sizes = [
      [portraitWidth, portraitHeight],
      [portraitHeight, portraitWidth],
    ];
    for (const theme of Object.keys(THEMES)) {
      for (const [width, height] of sizes) {
        const fileName = `${theme}-${width}x${height}.png`;
        if (written.has(fileName)) {
          continue;
        }
        written.add(fileName);
        await sharp(Buffer.from(buildSvg(width, height, theme)))
          .png({ compressionLevel: 9, palette: true })
          .toFile(path.join(OUTPUT_DIR, fileName));
      }
    }
  }

  console.info(`[KUE] Generated ${written.size} iOS splash screens in public/splash`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
