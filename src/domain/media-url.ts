/** Returns true when a stored media reference is an external HTTP(S) URL rather than a local/Blob key. */
export function isExternalMediaUrl(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }
  return /^https?:\/\//i.test(value.trim());
}

/**
 * Maps a stored media reference to a browser-usable image URL:
 * - Relative local/Blob keys (e.g. `artists/abc-1f2e3d.jpg`) -> `/api/media/...`
 * - External HTTPS URLs (e.g. CDN artwork when running on Vercel) -> returned as-is
 * Pure and framework-free so client components can use it.
 */
export function toMediaApiUrl(relativePath: string | null | undefined): string | null {
  if (!relativePath) {
    return null;
  }
  const trimmed = relativePath.trim();
  if (!trimmed) {
    return null;
  }
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^http:\/\//i.test(trimmed)) {
    return null;
  }
  const clean = trimmed.replace(/^\/+/, "");
  return clean ? `/api/media/${clean}` : null;
}
