export interface RetrievedImage {
  id: string;
  url: string;
  sourceUrl: string;
  title: string;
  alt: string;
  caption: string;
  attribution: string;
  width?: number;
  height?: number;
  slot?: number;
}

interface ImageCacheEntry {
  items: RetrievedImage[];
  expiresAt: number;
}

const IMAGE_CACHE_TTL_MS = 30 * 60_000;
const BENGALI_TRANSLATION_CACHE_TTL_MS = 6 * 60 * 60_000;
const MAX_IMAGE_CACHE_ENTRIES = 100;
const MAX_BENGALI_TRANSLATION_CACHE_ENTRIES = 200;
const DEFAULT_IMAGE_TIMEOUT_MS = 4_200;
const TRANSLATOR_TIMEOUT_MS = 2_800;
const HEAD_VERIFY_TIMEOUT_MS = 1_800;
const WIKIMEDIA_USER_AGENT =
  "ProStudyTutor/1.0 (https://aistudio.google.com; educational-diagram-retrieval)";

export type BengaliQueryTranslator = (
  bengaliQuery: string,
  timeoutMs: number
) => Promise<string | null>;

interface TranslationCacheEntry {
  englishQuery: string | null;
  expiresAt: number;
}

const imageSearchCache = new Map<string, ImageCacheEntry>();
const bengaliTranslationCache = new Map<string, TranslationCacheEntry>();
let defaultBengaliQueryTranslator: BengaliQueryTranslator | null = null;

export function setDefaultBengaliQueryTranslator(
  translator: BengaliQueryTranslator | null
): void {
  defaultBengaliQueryTranslator = translator;
}

const BLOCKED_TITLE_RE =
  /\b(commons-logo|wiki|ambox|padlock|question_book|disambig|disambiguation|flag_of_|coat_of_arms|signature|stub|icon|button|arrow|edit-icon|crystal_clear|nuvola_|gnome-|gtk-|oxygen480|placeholder|no_image|default_image|blank_map)\b/i;

const DIAGRAM_QUERY_HINT_RE =
  /\b(diagram|structure|anatomy|cross[- ]?section|labeled|labelled|cycle|circuit|apparatus|cell|organ|organelle|molecule|mitochondri|chloroplast|nephron|neuron|heart|brain|eye|ear|prism|lens|volcano|tectonic|delta|map)\b/i;

const ALLOWED_WIKIMEDIA_IMAGE_HOSTS = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);

const GENERIC_QUERY_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "for",
  "to",
  "and",
  "or",
  "with",
  "by",
  "from",
  "about",
  "diagram",
  "structure",
  "labeled",
  "labelled",
  "anatomy",
  "internal",
  "external",
  "parts",
  "part",
  "photo",
  "picture",
  "image",
  "images",
  "photos",
  "pictures",
  "diagrams",
  "illustration",
  "illustrations",
  "figure",
  "figures",
  "chart",
  "model",
  "overview",
  "cross",
  "section",
  "compare",
  "comparison",
  "difference",
  "between",
  "vs",
  "show",
  "explain",
  "how",
  "does",
  "work",
  "works",
  "what",
  "is",
  "are",
  "types",
  "kinds",
  "examples",
  "stages",
  "phases",
]);

const ENGLISH_DIAGRAM_TAG_RE = /(?:^|[-_ ])en(?:\.[a-z]{3,4})?$|\benglish\b/i;
const FOREIGN_LANG_DIAGRAM_TAG_RE =
  /(?:[-_ ](?:ar|as|bg|bn|ca|cs|da|de|el|eo|es|et|eu|fa|fi|fr|gl|he|hi|hr|hu|hy|id|it|ja|ka|kk|km|kn|ko|lt|lv|mk|ml|mr|ms|nl|ne|nn|no|pl|pt|ro|ru|si|sk|sl|sq|sr|sv|ta|te|th|tr|uk|ur|vi|zh))(?:[-_ ]|\.[a-z]{3,4}|$)/i;

const BENGALI_STEM_TO_ENGLISH: Array<[RegExp, string]> = [
  [/মাইটোকন্ড্রিয়া|মাইটোকনড্রিয়া/, "mitochondria diagram"],
  [/সালোকসংশ্লেষ/, "photosynthesis process diagram"],
  [/নেফ্রন/, "nephron kidney diagram"],
  [/নিউরন|স্নায়ুকোষ/, "neuron cell diagram"],
  [/হৃৎপিণ্ড|হৃদপিণ্ড/, "human heart anatomy diagram"],
  [/প্রতিসরণ|আলোর প্রতিসরণ/, "refraction of light prism"],
  [/উত্তল\s*লেন্স|লেন্স/, "convex lens ray diagram"],
  [/অবতল\s*লেন্স/, "concave lens ray diagram"],
  [/প্রিজম/, "optical prism light dispersion"],
  [/ওহমের\s*সূত্র|তড়িৎ\s*বর্তনী/, "ohms law electric circuit"],
  [/আগ্নেয়গিরি/, "volcano cross section diagram"],
  [/ব-দ্বীপ|বদ্বীপ/, "river delta formation"],
  [/মাইটোসিস/, "mitosis cell division diagram"],
  [/মিয়োসিস/, "meiosis cell division diagram"],
  [/প্রতিবর্ত\s*ক্রিয়া/, "reflex arc diagram"],
  [/পরাগযোগ/, "pollination flower diagram"],
  [/শ্বসন|ফুসফুস/, "human respiratory system diagram"],
  [/ডিএনএ/, "dna double helix structure"],
  [/ক্লোরোপ্লাস্ট/, "chloroplast structure diagram"],
  [/কোষ|প্রাণী\s*কোষ|উদ্ভিদ\s*কোষ/, "eukaryotic cell diagram"],
  [/নিউক্লিয়াস/, "cell nucleus diagram"],
  [/পাচনতন্ত্র|পৌষ্টিকতন্ত্র/, "human digestive system diagram"],
  [/চোখ|মানব\s*চক্ষু/, "human eye anatomy diagram"],
  [/কান/, "human ear anatomy diagram"],
  [/তড়িৎচুম্বকীয়\s*আবেশ/, "electromagnetic induction coil"],
  [/সরল\s*দোলক/, "simple pendulum physics diagram"],
  [/জলচক্র/, "water cycle diagram"],
];

export function translateBengaliStemQuery(rawQuery: string): string | null {
  if (!/[\u0980-\u09FF]/.test(rawQuery)) return null;
  const matches: string[] = [];
  for (const [pattern, english] of BENGALI_STEM_TO_ENGLISH) {
    if (pattern.test(rawQuery)) {
      matches.push(english);
    }
  }
  const asciiWords = rawQuery
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const combined = [...matches, ...(asciiWords.length >= 3 ? [asciiWords] : [])]
    .join(" ")
    .trim();
  return combined.length >= 3 ? sanitizeImageQuery(combined) : null;
}

export function clearImageCacheForTesting(): void {
  imageSearchCache.clear();
  bengaliTranslationCache.clear();
}

function sanitizeTranslatedEnglishQuery(
  rawTranslated: string | null | undefined,
  originalQuery: string
): string | null {
  if (typeof rawTranslated !== "string") return null;
  const cleaned = sanitizeImageQuery(
    rawTranslated
      .split(/\r?\n/)[0]
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/^(?:keywords?|query|search|english)\s*:\s*/i, "")
      .replace(/["'`]/g, "")
      .trim()
  );
  // Require meaningful Latin characters so untranslated chatter is rejected.
  if (cleaned.length < 3 || !/[a-zA-Z]{2,}/.test(cleaned)) return null;
  if (/^(?:sorry|cannot|unable|n\/a|none|null|unknown)\b/i.test(cleaned)) return null;

  const words = cleaned.split(/\s+/).slice(0, 10);
  const asciiTerms = originalQuery
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const lowerCombined = words.join(" ").toLowerCase();
  for (const term of asciiTerms) {
    if (!lowerCombined.includes(term.toLowerCase()) && words.length < 12) {
      words.push(term);
    }
  }
  return sanitizeImageQuery(words.join(" "));
}

async function resolveBengaliEnglishQuery(
  rawQuery: string,
  timeoutMs: number,
  customTranslator?: BengaliQueryTranslator
): Promise<string | null> {
  if (!/[\u0980-\u09FF]/.test(rawQuery)) return null;

  const normalizedKey = sanitizeImageQuery(rawQuery).toLowerCase();
  const cached = bengaliTranslationCache.get(normalizedKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.englishQuery;
  }

  const dictCandidate = translateBengaliStemQuery(rawQuery);
  const translator = customTranslator ?? defaultBengaliQueryTranslator;

  // Use fast zero-token dictionary match directly when the query is concise and covered.
  const bengaliWordCount = (rawQuery.match(/[\u0980-\u09FF]+/g) ?? []).length;
  if (dictCandidate && bengaliWordCount <= 4) {
    if (bengaliTranslationCache.size >= MAX_BENGALI_TRANSLATION_CACHE_ENTRIES) {
      const oldest = bengaliTranslationCache.keys().next().value;
      if (oldest) bengaliTranslationCache.delete(oldest);
    }
    bengaliTranslationCache.set(normalizedKey, {
      englishQuery: dictCandidate,
      expiresAt: Date.now() + BENGALI_TRANSLATION_CACHE_TTL_MS,
    });
    return dictCandidate;
  }

  if (translator) {
    const budget = Math.max(400, Math.min(TRANSLATOR_TIMEOUT_MS, timeoutMs));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const translated = await Promise.race<string | null>([
        translator(rawQuery, budget),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), budget);
        }),
      ]);
      const sanitized = sanitizeTranslatedEnglishQuery(translated, rawQuery);
      if (sanitized) {
        if (bengaliTranslationCache.size >= MAX_BENGALI_TRANSLATION_CACHE_ENTRIES) {
          const oldest = bengaliTranslationCache.keys().next().value;
          if (oldest) bengaliTranslationCache.delete(oldest);
        }
        bengaliTranslationCache.set(normalizedKey, {
          englishQuery: sanitized,
          expiresAt: Date.now() + BENGALI_TRANSLATION_CACHE_TTL_MS,
        });
        return sanitized;
      }
    } catch {
      // Fall back to dictionary match or original Bengali query
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (dictCandidate) {
    if (bengaliTranslationCache.size >= MAX_BENGALI_TRANSLATION_CACHE_ENTRIES) {
      const oldest = bengaliTranslationCache.keys().next().value;
      if (oldest) bengaliTranslationCache.delete(oldest);
    }
    bengaliTranslationCache.set(normalizedKey, {
      englishQuery: dictCandidate,
      expiresAt: Date.now() + BENGALI_TRANSLATION_CACHE_TTL_MS,
    });
    return dictCandidate;
  }

  return null;
}

export function sanitizeImageQuery(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>"{}|\\^`[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function stripHtmlToText(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isSafeWikimediaImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:" &&
      ALLOWED_WIKIMEDIA_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function isSafeWikimediaSourceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "commons.wikimedia.org" || host === "en.wikipedia.org";
  } catch {
    return false;
  }
}

export function isEducationalImageCandidate(
  title: string,
  mime?: string,
  width?: number,
  height?: number
): boolean {
  const lowerTitle = title.toLowerCase();
  if (!lowerTitle) return false;
  if (/\.(pdf|djvu|tiff?|ogg|ogv|webm|mp4|mp3|wav|mid|midi)$/i.test(lowerTitle)) {
    return false;
  }
  if (BLOCKED_TITLE_RE.test(lowerTitle)) {
    return false;
  }
  if (mime) {
    const lowerMime = mime.toLowerCase();
    const allowedMime =
      lowerMime === "image/png" ||
      lowerMime === "image/jpeg" ||
      lowerMime === "image/jpg" ||
      lowerMime === "image/svg+xml" ||
      lowerMime === "image/webp";
    if (!allowedMime) return false;
  }
  if (typeof width === "number" && typeof height === "number" && width > 0 && height > 0) {
    if (width < 260 || height < 180) return false;
    const ratio = width / height;
    if (ratio > 3.6 || ratio < 0.3) return false;
  }
  return true;
}

export function extractCoreQueryTerms(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09FF\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ""))
    .filter((t) => t.length >= 2 && !GENERIC_QUERY_STOPWORDS.has(t));

  return Array.from(new Set(tokens));
}

function tokenMatchesText(token: string, normalizedText: string): boolean {
  if (!token || !normalizedText) return false;
  if (normalizedText.includes(token)) return true;

  // Match plural/singular or scientific root forms (e.g. mitochondria <-> mitochondrion, volcano <-> volcanic)
  if (token.length >= 5) {
    const stemLen = Math.min(token.length - 1, Math.max(5, Math.floor(token.length * 0.72)));
    const stem = token.slice(0, stemLen);
    if (normalizedText.includes(stem)) return true;
  }
  return false;
}

function countCoreTermMatches(coreTerms: string[], candidateText: string): number {
  if (coreTerms.length === 0) return 0;
  const normalized = candidateText.toLowerCase().replace(/[_-]+/g, " ");
  let matches = 0;
  for (const term of coreTerms) {
    if (tokenMatchesText(term, normalized)) {
      matches += 1;
    }
  }
  return matches;
}

function cleanFileTitle(rawTitle: string): string {
  return rawTitle
    .replace(/^File:/i, "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b(?:edit\s*\d*|en|english|svg|labels|standalone version)\b\s*$/gi, "")
    .replace(/\s*\(\d{6,}\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanVerifiedDescription(raw: unknown, fallbackTitle: string): string {
  const stripped = stripHtmlToText(raw)
    .replace(/^(?:English|Deutsch|Français|Español|Italiano|Polski|Русский)\s*:\s*/i, "")
    .replace(/For further information.*$/i, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/[-_](?:en|english)\b\s*$/gi, "")
    .replace(/\s+edit\s*\d*\s*$/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const isUploaderMetaChatter =
    /^(?:this|the) (?:image|file|diagram|picture|photo) (?:is a corrected|was uploaded|was created by)|made sometime ago|original quote on the image/i.test(
      stripped
    );

  if (stripped.length >= 4 && !/^untitled$/i.test(stripped) && !isUploaderMetaChatter) {
    if (stripped.length <= 140) return stripped;
    const cut = stripped.slice(0, 140);
    const lastSpace = cut.lastIndexOf(" ");
    return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]+$/, "").trim();
  }
  return fallbackTitle;
}

function normalizeDedupKey(url: string, title: string): string {
  try {
    const parsed = new URL(url);
    const tail = parsed.pathname.split("/").pop() || "";
    const normalizedTail = decodeURIComponent(tail)
      .replace(/^\d+px-/, "")
      .replace(/\.png$/i, "")
      .toLowerCase();
    if (normalizedTail) return normalizedTail;
  } catch {
    // ignore
  }
  return title.toLowerCase();
}

function buildCommonsAttribution(extmetadata?: Record<string, { value?: string }>): string {
  const artist = stripHtmlToText(extmetadata?.Artist?.value)
    .replace(/^(by\s+)/i, "")
    .slice(0, 64);
  const credit = stripHtmlToText(extmetadata?.Credit?.value).slice(0, 64);
  const license = stripHtmlToText(extmetadata?.LicenseShortName?.value).slice(0, 32);

  const author =
    artist && !/^unknown/i.test(artist) && !/^own work$/i.test(artist)
      ? artist
      : credit && !/^own work$/i.test(credit)
        ? credit
        : "";

  if (author && license) return `${author} / Wikimedia Commons (${license})`;
  if (author) return `${author} / Wikimedia Commons`;
  if (license) return `Wikimedia Commons (${license})`;
  return "Wikimedia Commons";
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": WIKIMEDIA_USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyImageUrlReachable(
  imageUrl: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<boolean> {
  if (!isSafeWikimediaImageUrl(imageUrl)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(imageUrl, {
      method: "HEAD",
      headers: {
        "User-Agent": WIKIMEDIA_USER_AGENT,
      },
      signal: controller.signal,
    });
    if (response.ok) {
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      return !contentType || contentType.startsWith("image/");
    }
    if (response.status === 405 || response.status === 403) {
      const rangeResp = await fetcher(imageUrl, {
        method: "GET",
        headers: {
          "User-Agent": WIKIMEDIA_USER_AGENT,
          Range: "bytes=0-0",
        },
        signal: controller.signal,
      });
      if (!rangeResp.ok) return false;
      const contentType = (rangeResp.headers.get("content-type") || "").toLowerCase();
      return !contentType || contentType.startsWith("image/");
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

interface WikimediaCommonsSearchResponse {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        index?: number;
        title?: string;
        imageinfo?: Array<{
          url?: string;
          thumburl?: string;
          descriptionurl?: string;
          mime?: string;
          width?: number;
          height?: number;
          thumbwidth?: number;
          thumbheight?: number;
          extmetadata?: Record<string, { value?: string }>;
        }>;
      }
    >;
  };
}

interface WikipediaSearchResponse {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        index?: number;
        title?: string;
        fullurl?: string;
        pageimage?: string;
        thumbnail?: {
          source?: string;
          width?: number;
          height?: number;
        };
      }
    >;
  };
}

function scoreCandidate(
  query: string,
  coreTerms: string[],
  candidateTitle: string,
  candidateMetadataText: string,
  sourceKind: "commons" | "wikipedia",
  width = 0,
  height = 0,
  searchIndex?: number
): number {
  const combinedCandidateText = `${candidateTitle} ${candidateMetadataText}`.trim();
  const coreMatches = countCoreTermMatches(coreTerms, combinedCandidateText);

  // Rule 1: Strict Topic Relevance — reject candidates with zero core topic overlap
  if (coreTerms.length > 0 && coreMatches === 0) {
    return -1;
  }

  let score = sourceKind === "wikipedia" ? 18 : 15;
  if (typeof searchIndex === "number" && searchIndex >= 1) {
    score += Math.max(0, 16 - (searchIndex - 1) * 4);
  }

  score += coreMatches * 10;
  if (coreTerms.length >= 2 && coreMatches === coreTerms.length) {
    score += 14;
  }

  const lowerTitle = candidateTitle.toLowerCase();
  if (DIAGRAM_QUERY_HINT_RE.test(query)) {
    if (/(diagram|labeled|labelled|structure|anatomy|schema|cross|svg|en\.svg)/i.test(lowerTitle)) {
      score += 14;
    }
  }
  if (ENGLISH_DIAGRAM_TAG_RE.test(candidateTitle)) {
    score += 12;
  } else if (FOREIGN_LANG_DIAGRAM_TAG_RE.test(candidateTitle)) {
    score -= 22;
  }
  if (/\.svg/i.test(lowerTitle)) {
    score += 5;
  }
  if (width >= 500 && height >= 350) {
    score += 4;
  }
  if (width >= 800) {
    score += 4;
  }
  return score;
}

function pickAccurateCaption(
  captionFallback: string,
  verifiedDesc: string,
  cleanTitle: string,
  coreTerms: string[]
): string {
  const trimmedFallback = captionFallback.trim();
  if (!trimmedFallback) {
    return verifiedDesc || cleanTitle;
  }

  const hasNonAscii = /[^\u0000-\u007F]/.test(trimmedFallback);
  if (hasNonAscii) {
    // Allow localized caption (e.g. Bengali) since candidate already passed strict core-term relevance
    return trimmedFallback;
  }

  // For English captions, ensure the fallback actually aligns with the retrieved file/topic
  const candidateOverlap = countCoreTermMatches(
    coreTerms,
    `${cleanTitle} ${verifiedDesc}`
  );
  if (coreTerms.length === 0 || candidateOverlap > 0) {
    return trimmedFallback;
  }
  return verifiedDesc || cleanTitle;
}

async function searchCommonsImages(
  query: string,
  coreTerms: string[],
  captionFallback: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<Array<RetrievedImage & { _score: number }>> {
  const apiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}` +
    `&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=960`;

  const data = await fetchJsonWithTimeout<WikimediaCommonsSearchResponse>(apiUrl, timeoutMs, fetcher);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

  const results: Array<RetrievedImage & { _score: number }> = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const rawImageUrl = info.thumburl || info.url || "";
    const rawSourceUrl = info.descriptionurl || "";
    const width = info.thumbwidth ?? info.width;
    const height = info.thumbheight ?? info.height;
    const title = page.title || "";

    if (!isSafeWikimediaImageUrl(rawImageUrl)) continue;
    if (!isEducationalImageCandidate(title, info.mime, width, height)) continue;

    const cleanTitle = cleanFileTitle(title);
    const verifiedObjectName = cleanVerifiedDescription(info.extmetadata?.ObjectName?.value, "");
    const verifiedImageDesc = cleanVerifiedDescription(
      info.extmetadata?.ImageDescription?.value,
      verifiedObjectName || cleanTitle
    );
    const score = scoreCandidate(
      query,
      coreTerms,
      title,
      `${verifiedObjectName} ${verifiedImageDesc}`,
      "commons",
      width,
      height,
      page.index
    );
    if (score < 0) continue;

    const sourceUrl = isSafeWikimediaSourceUrl(rawSourceUrl)
      ? rawSourceUrl
      : `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
    const attribution = buildCommonsAttribution(info.extmetadata);
    const hasRichAuthor = !attribution.startsWith("Wikimedia Commons");

    const alt = verifiedImageDesc || verifiedObjectName || cleanTitle || query;
    const caption = pickAccurateCaption(
      captionFallback,
      verifiedObjectName || alt,
      cleanTitle,
      coreTerms
    );

    results.push({
      id: `commons-${page.pageid ?? results.length}`,
      url: rawImageUrl,
      sourceUrl,
      title: cleanTitle || query,
      alt,
      caption,
      attribution,
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      _score: score + (hasRichAuthor ? 3 : 0),
    });
  }
  return results;
}

async function searchWikipediaLeadImages(
  query: string,
  coreTerms: string[],
  captionFallback: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<Array<RetrievedImage & { _score: number }>> {
  const apiUrl =
    `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=4` +
    `&prop=pageimages|info&piprop=thumbnail|name&pithumbsize=960&inprop=url`;

  const data = await fetchJsonWithTimeout<WikipediaSearchResponse>(apiUrl, timeoutMs, fetcher);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

  const results: Array<RetrievedImage & { _score: number }> = [];
  for (const page of pages) {
    const thumb = page.thumbnail;
    const rawImageUrl = thumb?.source || "";
    const imageName = page.pageimage || page.title || "";
    const rawSourceUrl = page.fullurl || "";

    if (!rawImageUrl || !isSafeWikimediaImageUrl(rawImageUrl)) continue;
    if (!isEducationalImageCandidate(imageName, undefined, thumb?.width, thumb?.height)) continue;

    const articleTitle = (page.title || query).trim();
    const cleanedImageTitle = cleanFileTitle(imageName);
    const score = scoreCandidate(
      query,
      coreTerms,
      `${articleTitle} ${imageName}`,
      cleanedImageTitle,
      "wikipedia",
      thumb?.width,
      thumb?.height,
      page.index
    );
    if (score < 0) continue;

    const sourceUrl = isSafeWikimediaSourceUrl(rawSourceUrl)
      ? rawSourceUrl
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(articleTitle.replace(/\s+/g, "_"))}`;

    const alt =
      cleanedImageTitle && cleanedImageTitle.toLowerCase() !== articleTitle.toLowerCase()
        ? `${articleTitle} (${cleanedImageTitle})`
        : articleTitle;
    const caption = pickAccurateCaption(captionFallback, articleTitle, cleanedImageTitle, coreTerms);

    results.push({
      id: `wiki-${page.pageid ?? results.length}`,
      url: rawImageUrl,
      sourceUrl,
      title: articleTitle,
      alt,
      caption,
      attribution: `Wikipedia (${articleTitle}) / Wikimedia Commons`,
      ...(thumb?.width ? { width: thumb.width } : {}),
      ...(thumb?.height ? { height: thumb.height } : {}),
      _score: score,
    });
  }
  return results;
}

export async function retrieveEducationalImages(
  rawQuery: string,
  options?: {
    caption?: string;
    limit?: number;
    timeoutMs?: number;
    fetcher?: typeof fetch;
    verifyReachable?: boolean;
    queryTranslator?: BengaliQueryTranslator;
  }
): Promise<RetrievedImage[]> {
  const query = sanitizeImageQuery(rawQuery);
  if (query.length < 2) return [];

  const limit = Math.min(Math.max(options?.limit ?? 2, 1), 3);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_IMAGE_TIMEOUT_MS;
  const fetcher = options?.fetcher ?? fetch;
  const shouldVerifyReachable = options?.verifyReachable ?? options?.fetcher === undefined;
  const captionFallback = (options?.caption ?? "").trim().slice(0, 220);
  const coreTerms = extractCoreQueryTerms(query);
  const hasBengali = /[\u0980-\u09FF]/.test(query);

  const cacheKey = `${query.toLowerCase()}|${limit}`;
  const cached = imageSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items.map((item) => ({
      ...item,
      caption: pickAccurateCaption(captionFallback, item.alt, item.title, coreTerms),
    }));
  }

  const runSearchPair = async (
    searchQuery: string,
    searchTerms: string[]
  ): Promise<Array<RetrievedImage & { _score: number }>> => {
    const [commonsSettled, wikiSettled] = await Promise.allSettled([
      searchCommonsImages(searchQuery, searchTerms, captionFallback, timeoutMs, fetcher),
      searchWikipediaLeadImages(searchQuery, searchTerms, captionFallback, timeoutMs, fetcher),
    ]);
    return [
      ...(commonsSettled.status === "fulfilled" ? commonsSettled.value : []),
      ...(wikiSettled.status === "fulfilled" ? wikiSettled.value : []),
    ];
  };

  let combined: Array<RetrievedImage & { _score: number }> = [];
  let translatedQuery: string | null = null;

  if (hasBengali) {
    // Convert Bengali-only educational questions to English keywords first for stronger Wikimedia recall.
    translatedQuery = await resolveBengaliEnglishQuery(
      query,
      timeoutMs,
      options?.queryTranslator
    );
    if (translatedQuery && translatedQuery.toLowerCase() !== query.toLowerCase()) {
      combined = await runSearchPair(translatedQuery, extractCoreQueryTerms(translatedQuery));
    }

    // Fallback to original Bengali query if English translation was unavailable or returned no matches.
    if (combined.length === 0) {
      combined = await runSearchPair(query, coreTerms);
    }

    // Secondary fallback: try deterministic dictionary terms if AI translation missed results.
    if (combined.length === 0) {
      const dictFallback = translateBengaliStemQuery(rawQuery);
      if (
        dictFallback &&
        dictFallback.toLowerCase() !== query.toLowerCase() &&
        dictFallback.toLowerCase() !== (translatedQuery ?? "").toLowerCase()
      ) {
        combined = await runSearchPair(dictFallback, extractCoreQueryTerms(dictFallback));
      }
    }
  } else {
    combined = await runSearchPair(query, coreTerms);
  }

  if (combined.length === 0) {
    return [];
  }

  combined.sort((a, b) => b._score - a._score);

  const dedupedByKey = new Map<string, RetrievedImage>();
  for (const item of combined) {
    const dedupKey = normalizeDedupKey(item.url, item.title);
    const { _score: _, ...cleanItem } = item;
    const existing = dedupedByKey.get(dedupKey);
    if (!existing) {
      dedupedByKey.set(dedupKey, cleanItem);
      continue;
    }
    const existingIsGenericWiki = existing.attribution.startsWith("Wikipedia (");
    const candidateHasRichCommons =
      cleanItem.id.startsWith("commons-") && !cleanItem.attribution.startsWith("Wikimedia Commons");
    if (
      (cleanItem.width ?? 0) > (existing.width ?? 0) ||
      (existingIsGenericWiki && candidateHasRichCommons)
    ) {
      dedupedByKey.set(dedupKey, {
        ...existing,
        ...((cleanItem.width ?? 0) > (existing.width ?? 0)
          ? { url: cleanItem.url, width: cleanItem.width, height: cleanItem.height }
          : {}),
        ...(existingIsGenericWiki && candidateHasRichCommons
          ? {
              alt: cleanItem.alt,
              attribution: cleanItem.attribution,
              sourceUrl: cleanItem.sourceUrl,
            }
          : {}),
      });
    }
  }

  let candidates = Array.from(dedupedByKey.values()).slice(0, limit + 2);

  if (shouldVerifyReachable && candidates.length > 0) {
    const checks = await Promise.all(
      candidates.map((img) => verifyImageUrlReachable(img.url, HEAD_VERIFY_TIMEOUT_MS, fetcher))
    );
    candidates = candidates.filter((_, idx) => checks[idx]);
  }

  const finalItems = candidates.slice(0, limit);

  if (finalItems.length > 0) {
    if (imageSearchCache.size >= MAX_IMAGE_CACHE_ENTRIES) {
      const oldest = imageSearchCache.keys().next().value;
      if (oldest) imageSearchCache.delete(oldest);
    }
    imageSearchCache.set(cacheKey, {
      items: finalItems,
      expiresAt: Date.now() + IMAGE_CACHE_TTL_MS,
    });
  }

  return finalItems;
}
