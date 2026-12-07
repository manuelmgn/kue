export const SHARED_IMPORT_TEXT_LIMIT = 8000;
export const SHARED_IMPORT_URL_LIMIT = 2000;

export interface SharedImportContent {
  text: string;
  url: string;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\r\n?/g, "\n").trim();
}

function sanitizeSharedUrl(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return "";
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }
    return trimmed.slice(0, SHARED_IMPORT_URL_LIMIT);
  } catch {
    return "";
  }
}

const INLINE_URL_RE = /https?:\/\/[^\s<>()]+/i;

function stripTrailingUrlPunctuation(candidate: string): string {
  return candidate.replace(/[.,;:!?)\]]+$/, "");
}

function extractUrlFromText(value: string): { url: string; remainingText: string } {
  const match = value.match(INLINE_URL_RE);
  if (!match) {
    return { url: "", remainingText: value };
  }
  const rawMatch = match[0];
  const cleaned = stripTrailingUrlPunctuation(rawMatch);
  const url = sanitizeSharedUrl(cleaned);
  if (!url) {
    return { url: "", remainingText: value };
  }
  const remainingText = value
    .replace(rawMatch, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { url, remainingText };
}

/**
 * Normalizes the `title`, `text` and `url` query params delivered by the Android
 * Web Share Target. Returns `null` when nothing useful was shared so `/import`
 * can keep its default redirect behavior.
 */
export function resolveSharedImport(
  params: { title?: string; text?: string; url?: string } | null | undefined,
): SharedImportContent | null {
  if (!params) {
    return null;
  }

  const title = normalizeWhitespace(params.title ?? "");
  const rawText = normalizeWhitespace(params.text ?? "");
  const explicitUrl = sanitizeSharedUrl(params.url);

  let url = explicitUrl;
  let text = rawText;

  if (!url && rawText) {
    const extracted = extractUrlFromText(rawText);
    url = extracted.url;
    text = extracted.remainingText;
  } else if (url && text) {
    // Strip duplicated URL when Android passes it in both `url` and `text`.
    const stripped = text.replace(url, "").trim();
    text = stripped;
  }

  // When sharing a webpage from Chrome/Safari Android, the OS sends `title` + `url`
  // with no lineup body. Keep `text` empty so the editor opens Auto-sync directly
  // instead of prefilling the raw lineup textarea with the webpage title.
  const combinedText =
    url && !text ? "" : [title, text].filter(Boolean).join("\n").slice(0, SHARED_IMPORT_TEXT_LIMIT);

  if (!combinedText && !url) {
    return null;
  }
  return { text: combinedText, url };
}
