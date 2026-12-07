import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DomainError } from "@/domain/errors";
import { isExternalMediaUrl } from "@/domain/media-url";
import { validateLineupSourceUrl } from "@/server/clients/lineup-source";
import { cleanEnvString } from "@/server/env";

async function loadSharp() {
  const mod = await import("sharp");
  return mod.default;
}

export { isExternalMediaUrl, toMediaApiUrl } from "@/domain/media-url";

export type MediaBucket = "artists" | "albums" | "avatars" | "festivals";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MEDIA_DOWNLOAD_USER_AGENT = "KUE/1.0 (https://kue.app; festival-prep)";
export const MAX_AVATAR_INPUT_BYTES = 4 * 1024 * 1024; // 4 MB raw upload hard limit
export const MAX_AVATAR_OUTPUT_BYTES = 150 * 1024; // 150 KB post-reencode limit
export const MAX_LOGO_OUTPUT_BYTES = 250 * 1024; // 250 KB post-reencode limit for logos with alpha
export const MAX_AVATAR_PIXELS = 16_777_216; // 16 MP (4096x4096) anti-pixel-bomb limit
export const AVATAR_SIZE_PX = 256;
export const FESTIVAL_LOGO_MAX_PX = 512;
export const MIN_AVATAR_DIMENSION_PX = 16;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/pjpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const SIGNATURE_TO_FORMAT: Record<AllowedAvatarInputFormat, { ext: string; mime: string }> = {
  jpeg: { ext: ".jpg", mime: "image/jpeg" },
  png: { ext: ".png", mime: "image/png" },
  webp: { ext: ".webp", mime: "image/webp" },
};

const REJECTED_MIME_PREFIXES = ["text/", "application/json", "application/xml", "image/svg"];

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export function getMediaRootDir(overrideDir?: string): string {
  return path.resolve(
    /* turbopackIgnore: true */ overrideDir ??
      cleanEnvString(process.env.MEDIA_DIR) ??
      "./data/media",
  );
}

export function isVercelBlobEnabled(overrideMediaDir?: string): boolean {
  if (overrideMediaDir?.trim()) {
    return false;
  }
  return Boolean(
    cleanEnvString(process.env.BLOB_READ_WRITE_TOKEN) || cleanEnvString(process.env.BLOB_STORE_ID),
  );
}

let resolvedVercelBlobAccess: "private" | "public" | null = null;

export function getVercelBlobAccess(): "private" | "public" {
  return cleanEnvString(process.env.BLOB_ACCESS)?.toLowerCase() === "public" ? "public" : "private";
}

export function resetResolvedVercelBlobAccess(): void {
  resolvedVercelBlobAccess = null;
}

function getEffectiveVercelBlobAccess(): "private" | "public" {
  return resolvedVercelBlobAccess ?? getVercelBlobAccess();
}

function isBlobAccessMismatchError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    (message.includes("private") && message.includes("public")) ||
    message.includes("access must be") ||
    message.includes("cannot use private access") ||
    message.includes("cannot use public access")
  );
}

function toNormalizedMediaKey(safeAbsolutePath: string, overrideDir?: string): string {
  const root = getMediaRootDir(overrideDir);
  return path.relative(root, safeAbsolutePath).split(path.sep).join("/");
}

/**
 * Resolves a relative media path inside MEDIA_DIR with strict path traversal protection.
 * Returns null if the path escapes the media root or contains invalid characters.
 */
export function resolveSafeMediaPath(relativePath: string, overrideDir?: string): string | null {
  if (!relativePath || relativePath.includes("\0") || isExternalMediaUrl(relativePath)) {
    return null;
  }

  const root = getMediaRootDir(overrideDir);
  const normalizedInput = relativePath.replace(/^\/+/, "");
  const resolved = path.resolve(root, normalizedInput);

  if (!resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }

  return resolved;
}

/** Returns the image MIME type for a known extension, or `null` for anything else. */
export function getServableMediaType(filePath: string): string | null {
  return EXT_TO_MIME[path.extname(filePath).toLowerCase()] ?? null;
}

export function getMediaContentType(filePath: string): string {
  return getServableMediaType(filePath) ?? "application/octet-stream";
}

function sanitizeBaseName(baseName: string): string {
  return baseName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "media";
}

async function writeMediaBuffer(
  relativePath: string,
  buffer: Buffer,
  contentType: string,
  mediaDir?: string,
): Promise<void> {
  const targetPath = resolveSafeMediaPath(relativePath, mediaDir);
  if (!targetPath) {
    throw new DomainError("Ruta de almacenamiento no válida");
  }

  if (isVercelBlobEnabled(mediaDir)) {
    const normalizedKey = toNormalizedMediaKey(targetPath, mediaDir);
    const { put } = await import("@vercel/blob");
    const primaryAccess = getEffectiveVercelBlobAccess();
    try {
      await put(normalizedKey, buffer, {
        access: primaryAccess,
        contentType,
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return;
    } catch (error: unknown) {
      if (!isBlobAccessMismatchError(error)) {
        throw error;
      }
      const fallbackAccess = primaryAccess === "private" ? "public" : "private";
      if (process.env.NODE_ENV !== "test") {
        console.warn(
          `[KUE] Vercel Blob access mismatch (${primaryAccess}); retrying with "${fallbackAccess}". Set BLOB_ACCESS=${fallbackAccess} to match your store.`,
        );
      }
      await put(normalizedKey, buffer, {
        access: fallbackAccess,
        contentType,
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      resolvedVercelBlobAccess = fallbackAccess;
      return;
    }
  }

  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${randomBytes(6).toString("hex")}.tmp`;

  try {
    await writeFile(tmpPath, buffer);
    await rename(tmpPath, targetPath);
  } catch (writeErr) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw writeErr;
  }
}

export interface ServableMediaResult {
  body: Buffer | ReadableStream<Uint8Array>;
  contentType: string;
  contentLength?: number;
}

/**
 * Reads a validated media asset from Vercel Blob (when configured) or local `MEDIA_DIR`.
 * Returns `null` for unsafe paths, non-image extensions, or missing files.
 */
export async function readMediaFile(
  relativePath: string,
  mediaDir?: string,
): Promise<ServableMediaResult | null> {
  const safePath = resolveSafeMediaPath(relativePath, mediaDir);
  if (!safePath) {
    return null;
  }

  const contentType = getServableMediaType(safePath);
  if (!contentType) {
    return null;
  }

  if (isVercelBlobEnabled(mediaDir)) {
    const normalizedKey = toNormalizedMediaKey(safePath, mediaDir);
    const { get } = await import("@vercel/blob");
    const primaryAccess = getEffectiveVercelBlobAccess();
    let result: Awaited<ReturnType<typeof get>>;
    try {
      result = await get(normalizedKey, { access: primaryAccess });
    } catch (error: unknown) {
      if (!isBlobAccessMismatchError(error)) {
        throw error;
      }
      const fallbackAccess = primaryAccess === "private" ? "public" : "private";
      result = await get(normalizedKey, { access: fallbackAccess });
      resolvedVercelBlobAccess = fallbackAccess;
    }
    if (result?.statusCode !== 200 || !result.stream) {
      return null;
    }
    return {
      body: result.stream,
      contentType: result.blob.contentType || contentType,
      ...(typeof result.blob.size === "number" ? { contentLength: result.blob.size } : {}),
    };
  }

  try {
    const fileBuffer = await readFile(/* turbopackIgnore: true */ safePath);
    return {
      body: fileBuffer,
      contentType,
      contentLength: fileBuffer.byteLength,
    };
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT" || code === "EISDIR") {
      return null;
    }
    throw error;
  }
}

/** Best-effort removal of a previously cached media file. Never throws. */
export async function deleteMediaFile(
  relativePath: string | null | undefined,
  mediaDir?: string,
): Promise<void> {
  if (!relativePath || isExternalMediaUrl(relativePath)) {
    return;
  }
  const target = resolveSafeMediaPath(relativePath, mediaDir);
  if (!target) {
    return;
  }
  if (isVercelBlobEnabled(mediaDir)) {
    const normalizedKey = toNormalizedMediaKey(target, mediaDir);
    const { del } = await import("@vercel/blob");
    await del(normalizedKey).catch(() => undefined);
    return;
  }
  await rm(target, { force: true }).catch(() => undefined);
}

export interface DownloadMediaOptions {
  url: string;
  bucket: MediaBucket;
  baseName: string;
  mediaDir?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ResolveExternalMediaUrlOptions {
  url: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Verifies that an external image URL is reachable and serves a raster image, following
 * validated redirects and returning the final `https://` URL without downloading or uploading
 * the bytes to Vercel Blob.
 *
 * Used for auto-synced artist photos and album covers on Vercel so external CDN artwork does
 * not consume Vercel Blob Advanced Operations (`put()`).
 */
export async function resolveExternalMediaUrl(
  options: ResolveExternalMediaUrlOptions,
): Promise<string | null> {
  const { url, timeoutMs = 8_000, fetchImpl = fetch } = options;
  const redirectStatuses = new Set([301, 302, 303, 307, 308]);

  try {
    let currentUrl = validateLineupSourceUrl(url).toString();
    let response: Response | null = null;

    for (let hop = 0; hop <= 5; hop += 1) {
      const parsed = validateLineupSourceUrl(currentUrl);
      let attempt = await fetchImpl(parsed.toString(), {
        method: "HEAD",
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "manual",
        headers: {
          "User-Agent": MEDIA_DOWNLOAD_USER_AGENT,
          Accept: "image/jpeg,image/png,image/webp,image/*",
        },
      });

      if (attempt.status === 405 || attempt.status === 501 || attempt.status === 403) {
        void attempt.body?.cancel().catch(() => undefined);
        attempt = await fetchImpl(parsed.toString(), {
          method: "GET",
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "manual",
          headers: {
            "User-Agent": MEDIA_DOWNLOAD_USER_AGENT,
            Accept: "image/jpeg,image/png,image/webp,image/*",
            Range: "bytes=0-0",
          },
        });
      }

      if (redirectStatuses.has(attempt.status)) {
        const location = attempt.headers.get("location");
        void attempt.body?.cancel().catch(() => undefined);
        if (!location || hop === 5) {
          return null;
        }
        currentUrl = validateLineupSourceUrl(new URL(location, parsed).toString()).toString();
        continue;
      }

      response = attempt;
      break;
    }

    if (!response) {
      return null;
    }

    const ok = response.ok;
    const rawContentType = response.headers.get("content-type") ?? "";
    const status = response.status;
    void response.body?.cancel().catch(() => undefined);

    if (!ok) {
      if (process.env.NODE_ENV !== "test" && status !== 404) {
        console.warn(`[KUE] External media check failed: HTTP ${status} (${url})`);
      }
      return null;
    }

    const declaredMime = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (REJECTED_MIME_PREFIXES.some((prefix) => declaredMime.startsWith(prefix))) {
      return null;
    }
    if (
      declaredMime &&
      !declaredMime.startsWith("image/") &&
      declaredMime !== "application/octet-stream"
    ) {
      return null;
    }

    const finalParsed = validateLineupSourceUrl(currentUrl);
    if (finalParsed.protocol !== "https:") {
      return null;
    }

    return finalParsed.toString();
  } catch (error: unknown) {
    if (process.env.NODE_ENV !== "test") {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[KUE] External media check failed (${url}): ${message}`);
    }
    return null;
  }
}

/**
 * Downloads an image from an external URL, validates MIME type and max size (5 MB),
 * and writes it atomically (`tmp -> rename`) into
 * `<MEDIA_DIR>/<bucket>/<baseName>-<contentHash>.<ext>`.
 *
 * The content hash in the file name makes every distinct image a distinct URL, so the
 * `immutable` HTTP cache of `/api/media` never serves a stale photo after a re-sync.
 * Returns the relative path (e.g. `artists/art_1-3f9a0c1b2d.jpg`) or `null` on failure.
 */
async function readLimitedImageBuffer(response: Response): Promise<Buffer | null> {
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.byteLength > 0 && buffer.byteLength <= MAX_IMAGE_BYTES ? buffer : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return totalBytes > 0 ? Buffer.concat(chunks, totalBytes) : null;
}

export async function downloadAndSaveMedia(options: DownloadMediaOptions): Promise<string | null> {
  const { url, bucket, baseName, mediaDir, timeoutMs = 10_000, fetchImpl = fetch } = options;

  try {
    let currentUrl = validateLineupSourceUrl(url).toString();
    let response: Response | null = null;
    const redirectStatuses = new Set([301, 302, 303, 307, 308]);

    for (let hop = 0; hop <= 5; hop += 1) {
      const parsed = validateLineupSourceUrl(currentUrl);
      const attempt = await fetchImpl(parsed.toString(), {
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "manual",
        headers: {
          "User-Agent": MEDIA_DOWNLOAD_USER_AGENT,
          Accept: "image/jpeg,image/png,image/webp,image/*",
        },
      });

      if (redirectStatuses.has(attempt.status)) {
        const location = attempt.headers.get("location");
        if (!location || hop === 5) {
          return null;
        }
        currentUrl = validateLineupSourceUrl(new URL(location, parsed).toString()).toString();
        continue;
      }

      response = attempt;
      break;
    }

    if (!response?.ok) {
      // 404 is an expected "no artwork" answer (e.g. Cover Art Archive): keep logs quiet.
      if (process.env.NODE_ENV !== "test" && response?.status !== 404) {
        console.warn(
          `[KUE] Media download failed for ${bucket}/${baseName}: HTTP ${response?.status ?? "no-response"} (${url})`,
        );
      }
      return null;
    }

    const rawContentType = response.headers.get("content-type") ?? "";
    const declaredMime = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (REJECTED_MIME_PREFIXES.some((prefix) => declaredMime.startsWith(prefix))) {
      return null;
    }

    const declaredSize = Number(response.headers.get("content-length") ?? Number.NaN);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
      return null;
    }

    const buffer = await readLimitedImageBuffer(response);
    if (!buffer) {
      return null;
    }

    let ext = MIME_TO_EXT[declaredMime];
    let mime = declaredMime === "image/pjpeg" ? "image/jpeg" : declaredMime;
    if (!ext) {
      const detected = detectAllowedAvatarSignature(buffer);
      if (!detected) {
        return null;
      }
      ext = SIGNATURE_TO_FORMAT[detected].ext;
      mime = SIGNATURE_TO_FORMAT[detected].mime;
    }

    // Re-encode downloaded artwork to compact WebP (max 512px) to cut bandwidth & Vercel Blob
    // streaming latency by ~70-85%. Falls back to raw buffer if decode fails.
    let finalBuffer = buffer;
    let finalExt = ext;
    let finalMime = mime;
    try {
      const sharp = await loadSharp();
      const webpBuffer = await sharp(buffer, {
        limitInputPixels: MAX_AVATAR_PIXELS,
        sequentialRead: true,
        animated: false,
        failOn: "error",
      })
        .rotate()
        .resize(FESTIVAL_LOGO_MAX_PX, FESTIVAL_LOGO_MAX_PX, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
      if (webpBuffer.byteLength > 0 && webpBuffer.byteLength < buffer.byteLength) {
        finalBuffer = webpBuffer;
        finalExt = ".webp";
        finalMime = "image/webp";
      }
    } catch {
      // Keep original buffer/mime when input is not decodable by sharp (e.g. unit test fixtures)
    }

    const contentHash = createHash("sha256").update(finalBuffer).digest("hex").slice(0, 10);
    const relativePath = `${bucket}/${sanitizeBaseName(baseName)}-${contentHash}${finalExt}`;
    await writeMediaBuffer(relativePath, finalBuffer, finalMime, mediaDir);

    return relativePath;
  } catch (error: unknown) {
    if (process.env.NODE_ENV !== "test") {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[KUE] Media save failed for ${bucket}/${baseName}: ${message}`);
    }
    return null;
  }
}

export type AllowedAvatarInputFormat = "jpeg" | "png" | "webp";

/**
 * Inspects true binary magic bytes (ignoring user-supplied filename and Content-Type)
 * so SVG, HTML, XML, GIF, scripts, or polyglot files with non-raster headers are rejected
 * before reaching any decoder.
 */
export function detectAllowedAvatarSignature(buffer: Buffer): AllowedAvatarInputFormat | null {
  if (buffer.byteLength < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

export interface ProcessAndSaveAvatarOptions {
  buffer: Buffer;
  userId: string;
  previousAvatarPath?: string | null;
  mediaDir?: string;
}

/**
 * Validates, sanitizes, and re-encodes an uploaded avatar image from scratch:
 * 1. Enforces strict 4 MB raw byte limit and raster magic-byte signature (JPEG/PNG/WebP only).
 * 2. Caps decoded pixel budget at 16 MP (`limitInputPixels`) and rejects animated images.
 * 3. Auto-orients via EXIF, crops square 256x256, and re-encodes to clean WebP stripping
 *    all EXIF/GPS/XMP/ICC metadata and trailing binary payloads.
 * 4. Writes atomically into `<MEDIA_DIR>/avatars/` and removes any previous avatar file.
 */
export async function processAndSaveAvatar(options: ProcessAndSaveAvatarOptions): Promise<string> {
  const { buffer, userId, previousAvatarPath, mediaDir } = options;

  if (!buffer || buffer.byteLength === 0) {
    throw new DomainError("El archivo de imagen está vacío");
  }

  if (buffer.byteLength > MAX_AVATAR_INPUT_BYTES) {
    throw new DomainError("La imagen supera el tamaño máximo permitido (4 MB)");
  }

  const signature = detectAllowedAvatarSignature(buffer);
  if (!signature) {
    throw new DomainError("Formato de imagen no permitido. Usa JPEG, PNG o WebP estático.");
  }

  let cleanWebp: Buffer;
  try {
    const sharp = await loadSharp();
    const decoder = sharp(buffer, {
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
      animated: false,
      failOn: "error",
    });

    const meta = await decoder.metadata();
    if (
      !meta.format ||
      (meta.format !== "jpeg" && meta.format !== "png" && meta.format !== "webp")
    ) {
      throw new DomainError("Formato de imagen no válido");
    }

    if ((meta.pages ?? 1) > 1) {
      throw new DomainError("No se permiten imágenes animadas como avatar");
    }

    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width < MIN_AVATAR_DIMENSION_PX || height < MIN_AVATAR_DIMENSION_PX) {
      throw new DomainError(
        `La imagen es demasiado pequeña (mínimo ${MIN_AVATAR_DIMENSION_PX}×${MIN_AVATAR_DIMENSION_PX} px)`,
      );
    }
    if (width * height > MAX_AVATAR_PIXELS) {
      throw new DomainError("Las dimensiones de la imagen superan el límite de seguridad");
    }

    cleanWebp = await sharp(buffer, {
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
      animated: false,
      failOn: "error",
    })
      .rotate()
      .resize(AVATAR_SIZE_PX, AVATAR_SIZE_PX, {
        fit: "cover",
        position: "centre",
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
  } catch (err: unknown) {
    if (err instanceof DomainError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("pixel limit")) {
      throw new DomainError("Las dimensiones de la imagen superan el límite de seguridad");
    }
    throw new DomainError("No se pudo procesar la imagen. Asegúrate de subir un archivo válido.");
  }

  if (cleanWebp.byteLength === 0 || cleanWebp.byteLength > MAX_AVATAR_OUTPUT_BYTES) {
    throw new DomainError("La imagen procesada supera el tamaño máximo permitido");
  }

  const contentHash = createHash("sha256").update(cleanWebp).digest("hex").slice(0, 10);
  const relativePath = `avatars/usr_${sanitizeBaseName(userId)}-${contentHash}.webp`;
  if (!(previousAvatarPath === relativePath && isVercelBlobEnabled(mediaDir))) {
    await writeMediaBuffer(relativePath, cleanWebp, "image/webp", mediaDir);
  }

  if (previousAvatarPath && previousAvatarPath !== relativePath) {
    await deleteMediaFile(previousAvatarPath, mediaDir);
  }

  return relativePath;
}

export interface ProcessAndSaveFestivalLogoOptions {
  buffer: Buffer;
  festivalId: string;
  previousLogoPath?: string | null | undefined;
  mediaDir?: string | undefined;
}

/**
 * Validates, sanitizes, and re-encodes an uploaded festival logo image:
 * 1. Enforces 4 MB raw byte limit and raster magic-byte signature (JPEG/PNG/WebP only).
 * 2. Caps decoded pixel budget at 16 MP and rejects animated images.
 * 3. Preserves aspect ratio (`fit: "inside"` up to 512px) and alpha transparency while
 *    re-encoding to clean WebP and stripping all EXIF/GPS/XMP/ICC metadata.
 * 4. Writes atomically into `<MEDIA_DIR>/festivals/` and removes any previous logo file.
 */
export async function processAndSaveFestivalLogo(
  options: ProcessAndSaveFestivalLogoOptions,
): Promise<string> {
  const { buffer, festivalId, previousLogoPath, mediaDir } = options;

  if (!buffer || buffer.byteLength === 0) {
    throw new DomainError("El archivo de imagen está vacío");
  }

  if (buffer.byteLength > MAX_AVATAR_INPUT_BYTES) {
    throw new DomainError("La imagen supera el tamaño máximo permitido (4 MB)");
  }

  const signature = detectAllowedAvatarSignature(buffer);
  if (!signature) {
    throw new DomainError("Formato de imagen no permitido. Usa JPEG, PNG o WebP estático.");
  }

  let cleanWebp: Buffer;
  try {
    const sharp = await loadSharp();
    const decoder = sharp(buffer, {
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
      animated: false,
      failOn: "error",
    });

    const meta = await decoder.metadata();
    if (
      !meta.format ||
      (meta.format !== "jpeg" && meta.format !== "png" && meta.format !== "webp")
    ) {
      throw new DomainError("Formato de imagen no válido");
    }

    if ((meta.pages ?? 1) > 1) {
      throw new DomainError("No se permiten imágenes animadas como logo");
    }

    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width < MIN_AVATAR_DIMENSION_PX || height < MIN_AVATAR_DIMENSION_PX) {
      throw new DomainError(
        `La imagen es demasiado pequeña (mínimo ${MIN_AVATAR_DIMENSION_PX}×${MIN_AVATAR_DIMENSION_PX} px)`,
      );
    }
    if (width * height > MAX_AVATAR_PIXELS) {
      throw new DomainError("Las dimensiones de la imagen superan el límite de seguridad");
    }

    cleanWebp = await sharp(buffer, {
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
      animated: false,
      failOn: "error",
    })
      .rotate()
      .resize(FESTIVAL_LOGO_MAX_PX, FESTIVAL_LOGO_MAX_PX, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 86, alphaQuality: 90, effort: 4 })
      .toBuffer();
  } catch (err: unknown) {
    if (err instanceof DomainError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("pixel limit")) {
      throw new DomainError("Las dimensiones de la imagen superan el límite de seguridad");
    }
    throw new DomainError("No se pudo procesar el logo. Asegúrate de subir un archivo válido.");
  }

  if (cleanWebp.byteLength === 0 || cleanWebp.byteLength > MAX_LOGO_OUTPUT_BYTES) {
    throw new DomainError("El logo procesado supera el tamaño máximo permitido");
  }

  const contentHash = createHash("sha256").update(cleanWebp).digest("hex").slice(0, 10);
  const relativePath = `festivals/fest_${sanitizeBaseName(festivalId)}-${contentHash}.webp`;
  if (!(previousLogoPath === relativePath && isVercelBlobEnabled(mediaDir))) {
    await writeMediaBuffer(relativePath, cleanWebp, "image/webp", mediaDir);
  }

  if (previousLogoPath && previousLogoPath !== relativePath) {
    await deleteMediaFile(previousLogoPath, mediaDir);
  }

  return relativePath;
}

export const ARTIST_PHOTO_MAX_PX = 640;
export const MAX_ARTIST_PHOTO_OUTPUT_BYTES = 400 * 1024; // 400 KB post-reencode limit

export interface ProcessAndSaveArtistPhotoOptions {
  buffer: Buffer;
  artistId: string;
  previousPath?: string | null | undefined;
  mediaDir?: string | undefined;
}

/**
 * Validates and re-encodes an admin-uploaded artist photo:
 * raster magic-byte check (JPEG/PNG/WebP), 4 MB raw limit, pixel budget, no animation,
 * EXIF auto-orient, max 640 px and clean WebP (no metadata). Removes the previous file.
 */
export async function processAndSaveArtistPhoto(
  options: ProcessAndSaveArtistPhotoOptions,
): Promise<string> {
  const { buffer, artistId, previousPath, mediaDir } = options;

  if (!buffer || buffer.byteLength === 0) {
    throw new DomainError("El archivo de imagen está vacío");
  }
  if (buffer.byteLength > MAX_AVATAR_INPUT_BYTES) {
    throw new DomainError("La imagen supera el tamaño máximo permitido (4 MB)");
  }
  if (!detectAllowedAvatarSignature(buffer)) {
    throw new DomainError("Formato de imagen no permitido. Usa JPEG, PNG o WebP estático.");
  }

  let cleanWebp: Buffer | null = null;
  try {
    const sharp = await loadSharp();
    const decoderOptions = {
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
      animated: false,
      failOn: "error" as const,
    };

    const meta = await sharp(buffer, decoderOptions).metadata();
    if ((meta.pages ?? 1) > 1) {
      throw new DomainError("No se permiten imágenes animadas");
    }
    if (
      (meta.width ?? 0) < MIN_AVATAR_DIMENSION_PX ||
      (meta.height ?? 0) < MIN_AVATAR_DIMENSION_PX
    ) {
      throw new DomainError(
        `La imagen es demasiado pequeña (mínimo ${MIN_AVATAR_DIMENSION_PX}×${MIN_AVATAR_DIMENSION_PX} px)`,
      );
    }

    for (const quality of [82, 68, 52]) {
      const encoded = await sharp(buffer, decoderOptions)
        .rotate()
        .resize(ARTIST_PHOTO_MAX_PX, ARTIST_PHOTO_MAX_PX, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4 })
        .toBuffer();
      cleanWebp = encoded;
      if (encoded.byteLength <= MAX_ARTIST_PHOTO_OUTPUT_BYTES) {
        break;
      }
    }
  } catch (err: unknown) {
    if (err instanceof DomainError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("pixel limit")) {
      throw new DomainError("Las dimensiones de la imagen superan el límite de seguridad");
    }
    throw new DomainError("No se pudo procesar la imagen. Asegúrate de subir un archivo válido.");
  }

  if (
    !cleanWebp ||
    cleanWebp.byteLength === 0 ||
    cleanWebp.byteLength > MAX_ARTIST_PHOTO_OUTPUT_BYTES
  ) {
    throw new DomainError("La imagen procesada supera el tamaño máximo permitido");
  }

  const contentHash = createHash("sha256").update(cleanWebp).digest("hex").slice(0, 10);
  const relativePath = `artists/${sanitizeBaseName(artistId)}-${contentHash}.webp`;
  if (!(previousPath === relativePath && isVercelBlobEnabled(mediaDir))) {
    await writeMediaBuffer(relativePath, cleanWebp, "image/webp", mediaDir);
  }

  if (previousPath && previousPath !== relativePath) {
    await deleteMediaFile(previousPath, mediaDir);
  }

  return relativePath;
}
