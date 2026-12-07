#!/usr/bin/env node
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "public", "icons");
const SIZE = 192;
const ACID = "#CCFF00";
const BLACK = "#000000";

const GLYPHS = {
  lineup: `
    <g fill="${ACID}">
      <circle cx="58" cy="66" r="7"/>
      <rect x="78" y="60" width="62" height="12" rx="2"/>
      <circle cx="58" cy="96" r="7"/>
      <rect x="78" y="90" width="62" height="12" rx="2"/>
      <circle cx="58" cy="126" r="7"/>
      <rect x="78" y="120" width="62" height="12" rx="2"/>
    </g>`,
  agenda: `
    <g fill="none" stroke="${ACID}" stroke-width="9" stroke-linecap="square">
      <rect x="46" y="54" width="100" height="92"/>
      <path d="M46 84h100"/>
      <path d="M72 40v22M120 40v22"/>
    </g>
    <g fill="${ACID}">
      <rect x="66" y="98" width="14" height="14"/>
      <rect x="89" y="98" width="14" height="14"/>
      <rect x="112" y="98" width="14" height="14"/>
      <rect x="66" y="122" width="14" height="14"/>
      <rect x="89" y="122" width="14" height="14"/>
      <rect x="112" y="122" width="14" height="14"/>
    </g>`,
  festivals: `
    <g fill="none" stroke="${ACID}" stroke-width="9" stroke-linejoin="miter">
      <path d="M96 42 38 108h116Z"/>
      <path d="M46 108v42h100v-42"/>
      <path d="M96 108v42"/>
    </g>`,
};

function buildSvg(glyph) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="${BLACK}"/>
  ${glyph}
</svg>`;
}

await mkdir(OUTPUT_DIR, { recursive: true });

for (const [name, glyph] of Object.entries(GLYPHS)) {
  const output = path.join(OUTPUT_DIR, `shortcut-${name}-${SIZE}.png`);
  await sharp(Buffer.from(buildSvg(glyph)))
    .png()
    .toFile(output);
  console.log(`Generated ${path.relative(ROOT, output)}`);
}
