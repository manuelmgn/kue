import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  deleteMediaFile,
  downloadAndSaveMedia,
  getMediaContentType,
  getServableMediaType,
  getVercelBlobAccess,
  isExternalMediaUrl,
  isVercelBlobEnabled,
  MEDIA_DOWNLOAD_USER_AGENT,
  readMediaFile,
  resolveExternalMediaUrl,
  resolveSafeMediaPath,
  toMediaApiUrl,
} from "@/server/media-storage";

const server = setupServer();
let tempDir = "";

beforeAll(async () => {
  server.listen({ onUnhandledRequest: "error" });
  tempDir = await mkdtemp(path.join(os.tmpdir(), "kue-media-test-"));
});

afterEach(() => server.resetHandlers());

afterAll(async () => {
  server.close();
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe("server/media-storage", () => {
  it("blocks path traversal and resolves valid relative paths strictly inside MEDIA_DIR", () => {
    expect(resolveSafeMediaPath("../../etc/passwd", tempDir)).toBeNull();
    expect(resolveSafeMediaPath("../outside.jpg", tempDir)).toBeNull();
    expect(resolveSafeMediaPath("artists/../../secret", tempDir)).toBeNull();
    expect(resolveSafeMediaPath("", tempDir)).toBeNull();

    const valid = resolveSafeMediaPath("artists/tim.jpg", tempDir);
    expect(valid).toBe(path.join(tempDir, "artists", "tim.jpg"));
    expect(getMediaContentType("artists/tim.jpg")).toBe("image/jpeg");
    expect(toMediaApiUrl("artists/tim.jpg")).toBe("/api/media/artists/tim.jpg");
  });

  it("downloads and saves valid JPEG images atomically in MEDIA_DIR", async () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    server.use(
      http.get(
        "https://cdn.deezer.com/artist.jpg",
        () =>
          new HttpResponse(fakeJpeg, {
            status: 200,
            headers: { "Content-Type": "image/jpeg" },
          }),
      ),
    );

    const savedRel = await downloadAndSaveMedia({
      url: "https://cdn.deezer.com/artist.jpg",
      bucket: "artists",
      baseName: "art_123",
      mediaDir: tempDir,
    });

    expect(savedRel).toMatch(/^artists\/art_123-[a-f0-9]{10}\.jpg$/);
    if (!savedRel) {
      throw new Error("Expected savedRel");
    }
    const savedPath = resolveSafeMediaPath(savedRel, tempDir);
    if (!savedPath) {
      throw new Error("Expected valid savedPath");
    }
    const contents = await readFile(savedPath);
    expect(new Uint8Array(contents)).toEqual(fakeJpeg);

    expect(getServableMediaType(savedPath)).toBe("image/jpeg");
    expect(getServableMediaType("artists/art_123.tmp")).toBeNull();

    await deleteMediaFile(savedRel, tempDir);
    await expect(readFile(savedPath)).rejects.toThrow();
  });

  it("reads local media files via readMediaFile and rejects unsafe or missing paths", async () => {
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    server.use(
      http.get(
        "https://cdn.deezer.com/cover.png",
        () =>
          new HttpResponse(fakePng, {
            status: 200,
            headers: { "Content-Type": "image/png" },
          }),
      ),
    );

    const savedRel = await downloadAndSaveMedia({
      url: "https://cdn.deezer.com/cover.png",
      bucket: "albums",
      baseName: "alb_1",
      mediaDir: tempDir,
    });
    expect(savedRel).toBeTruthy();

    const loaded = await readMediaFile(savedRel as string, tempDir);
    expect(loaded).not.toBeNull();
    expect(loaded?.contentType).toBe("image/png");
    expect(loaded?.contentLength).toBe(fakePng.byteLength);
    expect(new Uint8Array(loaded?.body as Buffer)).toEqual(fakePng);

    expect(await readMediaFile("../../etc/passwd", tempDir)).toBeNull();
    expect(await readMediaFile("albums/missing.png", tempDir)).toBeNull();
    expect(await readMediaFile("albums/file.txt", tempDir)).toBeNull();
  });

  it("detects Vercel Blob mode and access level cleanly", () => {
    const prevToken = process.env.BLOB_READ_WRITE_TOKEN;
    const prevStoreId = process.env.BLOB_STORE_ID;
    const prevAccess = process.env.BLOB_ACCESS;

    try {
      delete process.env.BLOB_READ_WRITE_TOKEN;
      delete process.env.BLOB_STORE_ID;
      delete process.env.BLOB_ACCESS;

      expect(isVercelBlobEnabled()).toBe(false);
      expect(getVercelBlobAccess()).toBe("private");

      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
      expect(isVercelBlobEnabled()).toBe(true);
      expect(isVercelBlobEnabled(tempDir)).toBe(false);

      delete process.env.BLOB_READ_WRITE_TOKEN;
      process.env.BLOB_STORE_ID = "store_123";
      expect(isVercelBlobEnabled()).toBe(true);

      process.env.BLOB_ACCESS = "public";
      expect(getVercelBlobAccess()).toBe("public");
    } finally {
      if (prevToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
      else process.env.BLOB_READ_WRITE_TOKEN = prevToken;

      if (prevStoreId === undefined) delete process.env.BLOB_STORE_ID;
      else process.env.BLOB_STORE_ID = prevStoreId;

      if (prevAccess === undefined) delete process.env.BLOB_ACCESS;
      else process.env.BLOB_ACCESS = prevAccess;
    }
  });

  it("rejects non-image MIME types and oversized payloads", async () => {
    server.use(
      http.get(
        "https://cdn.deezer.com/not-image.html",
        () =>
          new HttpResponse("<html>oops</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          }),
      ),
      http.get(
        "https://cdn.deezer.com/huge.png",
        () =>
          new HttpResponse(new Uint8Array(10), {
            status: 200,
            headers: {
              "Content-Type": "image/png",
              "Content-Length": String(6 * 1024 * 1024),
            },
          }),
      ),
    );

    expect(
      await downloadAndSaveMedia({
        url: "https://cdn.deezer.com/not-image.html",
        bucket: "artists",
        baseName: "bad_mime",
        mediaDir: tempDir,
      }),
    ).toBeNull();

    expect(
      await downloadAndSaveMedia({
        url: "https://cdn.deezer.com/huge.png",
        bucket: "albums",
        baseName: "too_big",
        mediaDir: tempDir,
      }),
    ).toBeNull();
  });

  it("sends a proper User-Agent header and accepts raster images served as octet-stream", async () => {
    let seenUserAgent: string | null = null;
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    server.use(
      http.get("https://upload.wikimedia.org/artist-photo.jpg", ({ request }) => {
        seenUserAgent = request.headers.get("user-agent");
        return new HttpResponse(fakeJpeg, {
          status: 200,
          headers: { "Content-Type": "application/octet-stream" },
        });
      }),
    );

    const savedRel = await downloadAndSaveMedia({
      url: "https://upload.wikimedia.org/artist-photo.jpg",
      bucket: "artists",
      baseName: "wiki_art",
      mediaDir: tempDir,
    });

    expect(seenUserAgent).toBe(MEDIA_DOWNLOAD_USER_AGENT);
    expect(savedRel).toMatch(/^artists\/wiki_art-[a-f0-9]{10}\.jpg$/);
  });

  it("handles external HTTPS media URLs in toMediaApiUrl and guards local/blob path helpers", async () => {
    const extUrl = "https://cdn-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg";
    expect(isExternalMediaUrl(extUrl)).toBe(true);
    expect(isExternalMediaUrl("artists/art_1-abc.webp")).toBe(false);
    expect(toMediaApiUrl(extUrl)).toBe(extUrl);
    expect(toMediaApiUrl("http://insecure.example.com/cover.jpg")).toBeNull();
    expect(resolveSafeMediaPath(extUrl, tempDir)).toBeNull();
    expect(await readMediaFile(extUrl, tempDir)).toBeNull();
    await expect(deleteMediaFile(extUrl, tempDir)).resolves.toBeUndefined();
  });

  it("resolves reachable external HTTPS image URLs via HEAD, redirects, and GET fallback", async () => {
    let seenMethodOnFallback: string | null = null;
    server.use(
      http.head("https://commons.wikimedia.org/wiki/Special:FilePath/Band.jpg", () => {
        return new HttpResponse(null, {
          status: 302,
          headers: {
            Location: "https://upload.wikimedia.org/wikipedia/commons/band.jpg",
          },
        });
      }),
      http.head("https://upload.wikimedia.org/wikipedia/commons/band.jpg", () => {
        return new HttpResponse(null, {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }),
      http.head("https://cdn.example.com/no-head.webp", () => {
        return new HttpResponse(null, { status: 405 });
      }),
      http.get("https://cdn.example.com/no-head.webp", ({ request }) => {
        seenMethodOnFallback = request.method;
        return new HttpResponse(new Uint8Array([1, 2, 3]), {
          status: 206,
          headers: { "Content-Type": "image/webp" },
        });
      }),
      http.head("https://cdn.example.com/not-found.jpg", () => {
        return new HttpResponse(null, { status: 404 });
      }),
      http.head("https://cdn.example.com/page.html", () => {
        return new HttpResponse(null, {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      }),
      http.head("https://cdn.example.com/icon.svg", () => {
        return new HttpResponse(null, {
          status: 200,
          headers: { "Content-Type": "image/svg+xml" },
        });
      }),
      http.head("http://insecure.example.com/cover.jpg", () => {
        return new HttpResponse(null, {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }),
    );

    expect(
      await resolveExternalMediaUrl({
        url: "https://commons.wikimedia.org/wiki/Special:FilePath/Band.jpg",
      }),
    ).toBe("https://upload.wikimedia.org/wikipedia/commons/band.jpg");

    expect(
      await resolveExternalMediaUrl({
        url: "https://cdn.example.com/no-head.webp",
      }),
    ).toBe("https://cdn.example.com/no-head.webp");
    expect(seenMethodOnFallback).toBe("GET");

    expect(
      await resolveExternalMediaUrl({ url: "https://cdn.example.com/not-found.jpg" }),
    ).toBeNull();
    expect(await resolveExternalMediaUrl({ url: "https://cdn.example.com/page.html" })).toBeNull();
    expect(await resolveExternalMediaUrl({ url: "https://cdn.example.com/icon.svg" })).toBeNull();
    expect(
      await resolveExternalMediaUrl({ url: "http://insecure.example.com/cover.jpg" }),
    ).toBeNull();
  });
});
