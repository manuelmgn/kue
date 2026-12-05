import {
  wikipediaOpenSearchResponseSchema,
  wikipediaSummaryResponseSchema,
} from "@/domain/schemas";

const WIKI_USER_AGENT = "KUE/1.0 (https://kue.app; festival-prep)";

type WikiLang = "en" | "es";

export interface WikipediaArtistInfo {
  bio: string | null;
  imageUrl: string | null;
}

export interface WikipediaLookupOptions {
  timeoutMs?: number;
  preferredTitles?: Partial<Record<WikiLang, string>>;
  includeSpanishFallback?: boolean;
}

function getWikiBase(lang: WikiLang): { openSearchUrl: string; summaryUrl: string } {
  return {
    openSearchUrl: `https://${lang}.wikipedia.org/w/api.php`,
    summaryUrl: `https://${lang}.wikipedia.org/api/rest_v1/page/summary`,
  };
}

function isUsableRasterImageUrl(url: string | undefined): url is string {
  if (!url) {
    return false;
  }
  const lower = url.toLowerCase();
  if (lower.includes(".svg") || lower.includes("flag_of_") || lower.includes("commons-logo")) {
    return false;
  }
  return lower.startsWith("https://") || lower.startsWith("http://");
}

function trimEditorialSummary(rawText: string, maxChars = 400): string {
  const clean = rawText.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) {
    return clean;
  }

  const slice = clean.slice(0, maxChars);
  const lastPeriod = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
  );
  if (lastPeriod >= Math.floor(maxChars * 0.45)) {
    return slice.slice(0, lastPeriod + 1).trim();
  }

  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

async function openSearchTitles(
  query: string,
  lang: WikiLang,
  timeoutMs: number,
): Promise<string[]> {
  const params = new URLSearchParams({
    action: "opensearch",
    search: query,
    limit: "3",
    format: "json",
  });

  const { openSearchUrl } = getWikiBase(lang);
  const response = await fetch(`${openSearchUrl}?${params.toString()}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "User-Agent": WIKI_USER_AGENT,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    return [];
  }

  const json: unknown = await response.json();
  const parsed = wikipediaOpenSearchResponseSchema.safeParse(json);
  if (!parsed.success) {
    return [];
  }

  return parsed.data[1];
}

async function fetchSummaryByTitle(
  title: string,
  lang: WikiLang,
  timeoutMs: number,
): Promise<{ extract: string | null; imageUrl: string | null; isDisambiguation: boolean }> {
  const { summaryUrl } = getWikiBase(lang);
  const response = await fetch(`${summaryUrl}/${encodeURIComponent(title)}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "User-Agent": WIKI_USER_AGENT,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    return { extract: null, imageUrl: null, isDisambiguation: false };
  }

  const json: unknown = await response.json();
  const parsed = wikipediaSummaryResponseSchema.safeParse(json);
  if (!parsed.success) {
    return { extract: null, imageUrl: null, isDisambiguation: false };
  }

  if (parsed.data.type === "disambiguation") {
    return { extract: null, imageUrl: null, isDisambiguation: true };
  }

  const extract = parsed.data.extract?.trim();
  const imageUrl = isUsableRasterImageUrl(parsed.data.thumbnail?.source)
    ? parsed.data.thumbnail.source
    : isUsableRasterImageUrl(parsed.data.originalimage?.source)
      ? parsed.data.originalimage.source
      : null;

  return {
    extract: extract ? trimEditorialSummary(extract) : null,
    imageUrl,
    isDisambiguation: false,
  };
}

async function lookupWikipediaLang(
  artistName: string,
  lang: WikiLang,
  timeoutMs: number,
  preferredTitle?: string,
): Promise<WikipediaArtistInfo> {
  if (preferredTitle?.trim()) {
    const direct = await fetchSummaryByTitle(preferredTitle.trim(), lang, timeoutMs);
    if (direct.extract || direct.imageUrl) {
      return { bio: direct.extract, imageUrl: direct.imageUrl };
    }
  }

  const titles = await openSearchTitles(artistName, lang, timeoutMs);
  const disambigSuffixes =
    lang === "es" ? ["(músico)", "(banda)", "(cantante)"] : ["(musician)", "(band)"];

  for (const title of titles) {
    const result = await fetchSummaryByTitle(title, lang, timeoutMs);
    if (result.extract || result.imageUrl) {
      return { bio: result.extract, imageUrl: result.imageUrl };
    }
    if (result.isDisambiguation) {
      for (const suffix of disambigSuffixes) {
        const musicTitles = await openSearchTitles(`${artistName} ${suffix}`, lang, timeoutMs);
        for (const musicTitle of musicTitles) {
          const musicSummary = await fetchSummaryByTitle(musicTitle, lang, timeoutMs);
          if (musicSummary.extract || musicSummary.imageUrl) {
            return { bio: musicSummary.extract, imageUrl: musicSummary.imageUrl };
          }
        }
      }
    }
  }

  return { bio: null, imageUrl: null };
}

export async function fetchWikipediaArtistInfo(
  artistName: string,
  options: WikipediaLookupOptions = {},
): Promise<WikipediaArtistInfo> {
  const trimmed = artistName.trim();
  if (!trimmed) {
    return { bio: null, imageUrl: null };
  }

  const timeoutMs = options.timeoutMs ?? 8_000;
  const includeSpanishFallback = options.includeSpanishFallback ?? true;

  try {
    const enResult = await lookupWikipediaLang(
      trimmed,
      "en",
      timeoutMs,
      options.preferredTitles?.en,
    );
    if (enResult.bio && enResult.imageUrl) {
      return enResult;
    }

    if (!includeSpanishFallback) {
      return enResult;
    }

    const esResult = await lookupWikipediaLang(
      trimmed,
      "es",
      timeoutMs,
      options.preferredTitles?.es,
    );
    return {
      bio: enResult.bio ?? esResult.bio,
      imageUrl: enResult.imageUrl ?? esResult.imageUrl,
    };
  } catch {
    return { bio: null, imageUrl: null };
  }
}

export async function fetchWikipediaBio(
  artistName: string,
  timeoutMs = 8_000,
): Promise<string | null> {
  const info = await fetchWikipediaArtistInfo(artistName, {
    timeoutMs,
    includeSpanishFallback: false,
  });
  return info.bio;
}
