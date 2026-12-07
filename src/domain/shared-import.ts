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

function firstToken(value: string): string {
  return value.split(/\s+/)[0] ?? "";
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
  const urlFromText = explicitUrl ? "" : sanitizeSharedUrl(firstToken(rawText));
  const url = explicitUrl || urlFromText;

  let text = rawText;
  if (url && firstToken(text) === url) {
    text = text.slice(url.length).trim();
  }
  if (text === url) {
    text = "";
  }

  const combinedText = [title, text].filter(Boolean).join("\n").slice(0, SHARED_IMPORT_TEXT_LIMIT);

  if (!combinedText && !url) {
    return null;
  }
  return { text: combinedText, url };
}
