#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const ICONS_DIR = path.join(ROOT, "public", "icons");

const BG_COLOR = "#121212";
const MARK_COLOR = "#CCFF00";
const MARK_PATH =
  "M247.6 257.91 L247.6 236.52 L468 378.23 L325.9 378.23 L138.73 248.36 L311.39 133.77 L447.37 133.77 Z M44 133.77 L139.5 133.77 L139.5 378.23 L44 378.23 Z";

function buildStandardSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <title>KUE</title>
  <rect width="512" height="512" fill="${BG_COLOR}" />
  <path d="${MARK_PATH}" fill="${MARK_COLOR}" />
</svg>
`;
}

function buildMaskableSvg() {
  // Keep the K glyph comfortably inside Android's 80% safe zone for circular/squircle masks
  const scale = 0.72;
  const offset = (512 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <title>KUE</title>
  <rect width="512" height="512" fill="${BG_COLOR}" />
  <g transform="translate(${offset} ${offset}) scale(${scale})">
    <path d="${MARK_PATH}" fill="${MARK_COLOR}" />
  </g>
</svg>
`;
}

async function main() {
  const standardSvg = buildStandardSvg();
  const maskableSvg = buildMaskableSvg();
  const standardBuf = Buffer.from(standardSvg);
  const maskableBuf = Buffer.from(maskableSvg);

  await writeFile(path.join(ICONS_DIR, "icon.svg"), standardSvg, "utf8");

  await Promise.all([
    sharp(standardBuf)
      .resize(180, 180)
      .png()
      .toFile(path.join(ROOT, "public", "apple-touch-icon.png")),
    sharp(standardBuf).resize(180, 180).png().toFile(path.join(ICONS_DIR, "apple-touch-icon.png")),
    sharp(standardBuf).resize(192, 192).png().toFile(path.join(ICONS_DIR, "icon-192.png")),
    sharp(standardBuf).resize(512, 512).png().toFile(path.join(ICONS_DIR, "icon-512.png")),
    sharp(maskableBuf).resize(192, 192).png().toFile(path.join(ICONS_DIR, "icon-maskable-192.png")),
    sharp(maskableBuf).resize(512, 512).png().toFile(path.join(ICONS_DIR, "icon-maskable-512.png")),
  ]);

  console.info("[KUE] Regenerated dark-friendly PWA icons with #CCFF00 mark on #121212 background");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
