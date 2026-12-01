function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates and sanitizes post-auth `next` redirect paths so only safe same-origin
 * relative paths (starting with a single `/`, no backslashes or control characters)
 * are accepted.
 */
export function sanitizeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) {
    return fallback;
  }
  const candidate = raw.trim();
  if (
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/\\") ||
    candidate.includes("\\") ||
    hasControlCharacter(candidate)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, "http://kue.invalid");
    if (parsed.origin !== "http://kue.invalid") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
