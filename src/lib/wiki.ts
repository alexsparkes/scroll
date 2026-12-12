/**
 * Thin client for the public Wikimedia APIs. Everything here is CORS-enabled
 * (`origin=*`), needs no key, validates language & namespaces at runtime,
 * retries 429/503 responses politely, and is cancellable via AbortSignal.
 */
import { getSettings } from "../state/settings";

export const LANGUAGES = [
  { code: "en", native: "English" },
  { code: "es", native: "Español" },
  { code: "fr", native: "Français" },
  { code: "de", native: "Deutsch" },
  { code: "pt", native: "Português" },
  { code: "it", native: "Italiano" },
  { code: "ja", native: "日本語" },
] as const;

export type LangCode = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LANG: LangCode = "en";

export function isLang(code: string | undefined | null): code is LangCode {
  return LANGUAGES.some((l) => l.code === code);
}

export function assertLang(code: string): LangCode {
  if (!isLang(code)) throw new WikiError(`Unsupported language: ${code}`);
  return code;
}

export interface WikiImage {
  src: string;
  /** Un-resized Wikimedia-provided URL to fall back to if a resized bucket fails. */
  fallbackSrc?: string;
  width: number;
  height: number;
}

/** The lightweight article shape used by the feed, search, saved and reader. */
export type ArticleSource =
  | { kind: "topic"; topic: string }
  | { kind: "link"; from: string }
  | { kind: "day"; year?: number }
  | { kind: "random" };

export interface Article {
  id: string;
  lang: LangCode;
  title: string;
  extract: string;
  description?: string;
  image?: WikiImage;
  /** Estimated reading time in minutes (0 when unknown). */
  minutes: number;
  /** Where the recommender found it (only set when taste-based mixing is on). */
  source?: ArticleSource;
  /** Topic id when known (topic-sourced articles). */
  topic?: string;
}

export const articleId = (lang: string, title: string) =>
  `${lang}:${title.replace(/_/g, " ")}`;

export function wikiUrl(lang: string, title: string, mobile = false) {
  const safeLang = assertLang(lang);
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  return `https://${safeLang}${mobile ? ".m" : ""}.wikipedia.org/wiki/${slug}`;
}

/** Roughly how long the full article takes to read, from its wikitext size. */
export function estimateMinutes(bytes: number | undefined, lang: string) {
  if (!bytes || bytes <= 0) return 0;
  if (lang === "ja") {
    // ~3 bytes per character, ~60% of wikitext is prose, ~500 chars per minute.
    return Math.max(1, Math.round(((bytes / 3) * 0.6) / 500));
  }
  // ~6 bytes per word incl. markup; ~55% is prose; 230 wpm.
  return Math.max(1, Math.round((bytes * 0.55) / 6 / 230));
}

type Params = Record<string, string | number | undefined>;

export class WikiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "WikiError";
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    const id = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        window.clearTimeout(id);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      },
      { once: true }
    );
  });
}

async function fetchWithRetry(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, init);
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      const retryAfter = Number(res.headers.get("Retry-After"));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 4000)
        : 450 * Math.pow(2, attempt);
      await sleep(delay, init.signal ?? undefined);
      continue;
    }
    return res;
  }
  throw new WikiError("Wikipedia rate limited", 429);
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithRetry(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new WikiError(`Wikipedia answered ${res.status}`, res.status);
  return (await res.json()) as T;
}

export async function action<T>(lang: string, params: Params, signal?: AbortSignal) {
  const safeLang = assertLang(lang);
  const qs = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
  });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.set(k, String(v));
  }
  return getJson<T>(`https://${safeLang}.wikipedia.org/w/api.php?${qs}`, signal);
}

export interface RawPage {
  pageid: number;
  title: string;
  index?: number;
  extract?: string;
  description?: string;
  length?: number;
  thumbnail?: WikiImage & { source: string };
  missing?: boolean;
}

const DISAMBIGUATION =
  /\b(may refer to|puede (referirse|referir)|peut (désigner|faire référence)|bezeichnet|steht für|pode (referir|designar)|può riferirsi|を指す|可以指)\b/i;

/** Non-mainspace prefixes across the 7 supported editions. */
const NON_ARTICLE_NS =
  /^(Main_Page|Special|Spécial|Especial|Spezial|特別|Wikipedia|Wikipédia|ウィキペディア|Portal|Portail|Portál|ポータル|File|Image|Fichier|Archivo|Datei|Arquivo|ファイル|Help|Aide|Ayuda|Hilfe|Ajuda|Aiuto|ヘルプ|Category|Catégorie|Categoría|Kategorie|Categoria|カテゴリ|Template|Modèle|Plantilla|Vorlage|Predefinição|テンプレート|Talk|Discussion|Discusión|Diskussion|Discussão|Discussione|ノート|User|Utilisateur|Usuario|Benutzer|Usuário|Utente|利用者|Draft|Brouillon|Borrador|Module|Módulo|Modul|モジュール|Media|TimedText|Book):/i;

const MAIN_PAGES = /^(Main Page|Main_Page|Pagina principale|Hauptseite|Accueil|Portada|Página principal|メインページ)$/i;

export function isArticleTitle(title: string) {
  const t = title.trim();
  if (!t || t.length > 255) return false;
  if (t === "." || t === ".." || /[|#\r\n\0]/.test(t)) return false;
  return !NON_ARTICLE_NS.test(t) && !MAIN_PAGES.test(t);
}

export const isAllowedArticleTitle = isArticleTitle;

/** Official Wikimedia thumbnail width buckets (arbitrary widths return HTTP 400). */
const WIKI_THUMB_STEPS = [250, 330, 500, 960, 1280] as const;

export function snapWikiWidth(width: number, maxWidth?: number): number {
  const cap = maxWidth && maxWidth > 0 ? Math.min(width, maxWidth) : width;
  let chosen: number = WIKI_THUMB_STEPS[0];
  for (const step of WIKI_THUMB_STEPS) {
    if (step <= cap) chosen = step;
  }
  return chosen;
}

/** Pick a Wikimedia-standard thumbnail bucket suited to this screen. */
export function preferredThumbWidth(): number {
  if (typeof window === "undefined") return 960;
  const px = Math.max(window.innerWidth, window.innerHeight * 0.62) * Math.min(window.devicePixelRatio || 1, 2);
  return px <= 560 ? 500 : px <= 1040 ? 960 : 1280;
}

/** Strip bulky Wikipedia pronunciation/script parentheticals at the start of an extract for a cleaner hook. */
export function cleanHook(extract: string): string {
  const trimmed = extract.trim();
  if (!trimmed) return "";
  // Remove a single leading parenthetical block (IPA, foreign scripts, birth/death dates) inside the opening 90 chars.
  return trimmed
    .replace(/^([^(.!?。]{2,80}?)\s*\([^()]{6,140}\)\s*/, "$1 ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Heuristics for unappealing visual plates (flags, coats of arms, blank maps, SVGs, tiny thumbnails). */
const POOR_PLATE_IMG =
  /(\.svg(\.png)?(?:\?|$)|\/Flag_of_|\/Coat_of_arms|\/Blason_|\/Escudo_|\/Wappen_|\/Locator_map|\/Location_map|\/Blank_map|\/Map_of_.*_in_|\/Commons-logo|\/Wiki.*logo|\/Question_book|\/Ambox_|\/Symbol_)/i;

function isGoodPlateImage(img?: WikiImage): boolean {
  if (!img) return false;
  if (img.width < 320 || img.height < 220) return false;
  // Reject extreme banners/ribbons that crop terribly full-bleed.
  const ratio = img.width / img.height;
  if (ratio > 3.2 || ratio < 0.32) return false;
  if (POOR_PLATE_IMG.test(img.src)) return false;
  return true;
}

/**
 * Lightweight, multilingual content-safety screen for Safe Feed & Quiz generation.
 * Keeps explicit pornography, graphic clinical/anatomical pathology, extreme gore,
 * and self-harm out of auto-scrolled full-bleed plates and cheerful trivia quizzes.
 */
const SENSITIVE_TEXT =
  /\b(pornograph\w*|erotic\w*|hentai|bdsm|fetishism|sex(ual)?\s+(act|position|toy|abuse|assault|offender|violence)|prostitut\w*|genital\w*|vulva|penis|scrotum|clitoris|masturbat\w*|orgasm|ejaculat\w*|incest|rape|pedophil\w*|paedophil\w*|suicide|self[- ]harm|autopsy|necros[ie]s|gangrene|decapitat\w*|beheading|lynching|torture|genocide|massacre|holocaust|serial\s+killer|mass\s+murder|school\s+shooting|terrorist\s+attack|carcinoma|melanoma|sarcoma|ulcer|lesion|abscess|amputat\w*|hemorrhage|haemorrhage|prolapse|parasitic\s+worm)\b/i;

/**
 * Violent-crime pages, matched by the SHAPE of how Wikipedia names an event rather than by loose words,
 * because words like "murder", "shooting" or "assassination" are also film, sport, fiction and history
 * ("Murder on the Orient Express", "Shooting at the 2024 Olympics", "Assassination of Julius Caesar").
 *  - Titles that start with the crime: "Killing of …", "Murder of …", "Stabbing of …".
 *  - Titles that end in "… shooting" (Parkland shooting), except sport and photography.
 *  - Short descriptions that name the event: "2026 killing in Brooklyn", "unsolved murder in Boulder".
 */
const CRIME_TITLE_START =
  /^(murders?|killings?|stabbings?|shootings?|rape|kidnapping)\s+of\b|^(Mord an|Meurtre de|Omicidio di|Homicídio de)\b/i;
const CRIME_TITLE_END = /\bshootings?$/i;
const NOT_CRIME_SHOOTING = /^shooting\b|\b(skeet|trap|clay|target|sport|sporting|practical|rifle|pistol|air|photo|film|video)\s+shooting$/i;
const CRIME_DESCRIPTION =
  /\b\d{4}\s+(killings?|murders?|shootings?|stabbings?|massacres?)\b|\b(unsolved|serial|double|triple|mass|spree)\s+(murders?|killings?|homicides?)\b|\b(mass|school|church|nightclub|workplace)\s+shootings?\b|\b(death|deaths)\s+of\s+(a\s+)?(child|toddler|infant|baby|teen\w*)\b|\bchild\s+(abuse|murder)\b/i;

export function isSensitiveArticle(article: Pick<Article, "title" | "description" | "extract">): boolean {
  const title = article.title.replace(/_/g, " ");
  const description = article.description ?? "";
  const sample = `${title} ${description} ${article.extract.slice(0, 260)}`;
  if (SENSITIVE_TEXT.test(sample)) return true;
  if (CRIME_TITLE_START.test(title)) return true;
  if (CRIME_TITLE_END.test(title) && !NOT_CRIME_SHOOTING.test(title)) return true;
  return CRIME_DESCRIPTION.test(description);
}

/** Year-in-review and "Deaths in 2026" style index pages (all editions): poor rows in a ranked list. */
const LIST_PAGE_TITLE =
  /^(Deaths in|Births in|\d{4} in |Lists? of|Liste[sn]? (der|des|de|von)|Lista[s]? (de|di|dei|degli|delle|do|da)\b|Décès en|Muertes en|Defunciones de|Todesfälle|Mortes em|Morti nel|Decessi del|Nati nel|\d{4}年)/i;

/**
 * The "Most read" pages shown in Discover and Search: real articles only, no index pages, and no
 * graphic or violent-crime pages while Safe Feed is on.
 */
export function visibleMostRead(pages: FeedPage[], lang: LangCode, safe: boolean, limit: number): FeedPage[] {
  const out: FeedPage[] = [];
  for (const p of pages) {
    if (!isArticleTitle(p.title) || LIST_PAGE_TITLE.test(p.title.replace(/_/g, " "))) continue;
    if (safe && isSensitiveArticle(pageToArticle(p, lang))) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

export function toArticle(page: RawPage, lang: LangCode): Article | null {
  const extract = (page.extract ?? "").trim();
  if (!extract) return null;
  return {
    id: articleId(lang, page.title),
    lang,
    title: page.title,
    extract,
    description: page.description,
    image: page.thumbnail
      ? {
          src: page.thumbnail.source,
          width: page.thumbnail.width,
          height: page.thumbnail.height,
        }
      : undefined,
    minutes: estimateMinutes(page.length, lang),
  };
}

export const byIndex = (a: RawPage, b: RawPage) => (a.index ?? 0) - (b.index ?? 0);

export function feedProps(): Record<string, string | number> {
  return {
    prop: "extracts|pageimages|description|info",
    exintro: 1,
    explaintext: 1,
    exsentences: 4,
    exlimit: "max",
    piprop: "thumbnail",
    pithumbsize: preferredThumbWidth(),
    pilimit: "max",
  };
}

export const FEED_PROPS = {
  prop: "extracts|pageimages|description|info",
  exintro: 1,
  explaintext: 1,
  exsentences: 4,
  exlimit: "max",
  piprop: "thumbnail",
  pithumbsize: 1280,
  pilimit: "max",
} as const;

export async function fetchRandomBatch(
  lang: LangCode,
  signal?: AbortSignal,
  limit = 20
): Promise<Article[]> {
  const data = await action<{ query?: { pages?: RawPage[] } }>(
    lang,
    {
      generator: "random",
      grnnamespace: 0,
      grnlimit: limit,
      ...feedProps(),
    },
    signal
  );
  return feedWorthy(data.query?.pages ?? [], lang);
}

/** Titles that are lists, year pages or other index-like pages, per edition. */
const INDEXY =
  /^(List of|Lists of|Index of|Outline of|Timeline of|Glossary of|Bibliography of|Filmography|Discography|Liste |Lista |Elenco |Anexo:|Cronologia |Cronología |Chronologie |Zeitleiste |Übersicht |Wikipedia|Portal:|Category:|一覧|年表|\d{3,4}( in |年|$)|\d{4}[–-]\d{2,4} )/i;
const LISTY_EXTRACT =
  /^(This (is a )?list|The following is a list|Esta es una lista|Voici une liste|Dies ist eine Liste|Questa è una lista)/i;

/**
 * Pages that make a genuinely compelling full-screen plate: substantive article
 * (not a tiny stub), no disambiguations or lists, clean photography (no flags,
 * maps, SVGs, or tiny icons), and Safe Feed compliance when enabled.
 */
export function feedWorthy(pages: RawPage[], lang: LangCode): Article[] {
  const safe = getSettings().safeFeed;
  const minChars = lang === "ja" ? 65 : 120;
  const minTextOnlyChars = lang === "ja" ? 180 : 360;
  const out: Article[] = [];
  for (const page of pages.slice().sort(byIndex)) {
    const article = toArticle(page, lang);
    if (!article) continue;
    if (!isArticleTitle(article.title)) continue;
    if (article.extract.length < minChars) continue;
    // Filter out tiny stubs (e.g. 200-person villages / one-line bios) when byte length is known.
    if (page.length !== undefined && page.length < 3200) continue;
    if (INDEXY.test(article.title) || LISTY_EXTRACT.test(article.extract)) continue;
    if (DISAMBIGUATION.test(article.extract.slice(0, 200))) continue;
    if (safe && isSensitiveArticle(article)) continue;

    if (!isGoodPlateImage(article.image)) {
      // Strip low-quality/flag/map images so they don't ruin full-bleed plates.
      article.image = undefined;
      if (article.extract.length < minTextOnlyChars) continue;
      if (Math.random() < 0.92) continue;
    }
    out.push(article);
  }
  return out;
}

export async function fetchSearch(
  lang: LangCode,
  query: string,
  signal?: AbortSignal
): Promise<Article[]> {
  const data = await action<{ query?: { pages?: RawPage[] } }>(
    lang,
    {
      generator: "search",
      gsrsearch: query,
      gsrlimit: 15,
      gsrnamespace: 0,
      prop: "extracts|pageimages|description|info",
      exintro: 1,
      explaintext: 1,
      exsentences: 2,
      exlimit: "max",
      piprop: "thumbnail",
      pithumbsize: 330,
      pilimit: "max",
    },
    signal
  );
  return (data.query?.pages ?? [])
    .slice()
    .sort(byIndex)
    .map((p) => toArticle(p, lang) ?? emptyArticle(p, lang));
}

function emptyArticle(page: RawPage, lang: LangCode): Article {
  return {
    id: articleId(lang, page.title),
    lang,
    title: page.title,
    extract: "",
    description: page.description,
    image: page.thumbnail
      ? { src: page.thumbnail.source, width: page.thumbnail.width, height: page.thumbnail.height }
      : undefined,
    minutes: estimateMinutes(page.length, lang),
  };
}

/* ───────────────────────────── Summary + full article + related ───────────── */

interface RawSummary {
  title: string;
  displaytitle?: string;
  description?: string;
  extract?: string;
  thumbnail?: WikiImage & { source: string };
  originalimage?: WikiImage & { source: string };
  type?: string;
  namespace?: { id: number };
}

export interface ArticleDetail {
  article: Article;
  /** Large lead image for the reader header. */
  hero?: WikiImage;
  html: string;
}

/**
 * Pick the sharpest valid Wikimedia image up to `targetWidth` without ever
 * requesting a non-standard width or upscaling past `originalimage.width` (both return HTTP 400).
 */
function bestWikiImage(
  thumb: (WikiImage & { source: string }) | undefined,
  orig: (WikiImage & { source: string }) | undefined,
  targetWidth: number
): WikiImage | undefined {
  if (orig && orig.width > 0 && orig.width <= targetWidth) {
    return {
      src: orig.source,
      fallbackSrc: thumb?.source,
      width: orig.width,
      height: orig.height,
    };
  }
  if (thumb) {
    const maxW = orig?.width ? orig.width - 1 : undefined;
    const resized = resizeThumb(thumb.source, targetWidth, maxW);
    return {
      src: resized,
      fallbackSrc: resized !== thumb.source ? thumb.source : undefined,
      width: thumb.width,
      height: thumb.height,
    };
  }
  if (orig) {
    return { src: orig.source, width: orig.width, height: orig.height };
  }
  return undefined;
}

export async function fetchSummary(
  lang: LangCode,
  title: string,
  signal?: AbortSignal
): Promise<{ article: Article; hero?: WikiImage }> {
  const safeLang = assertLang(lang);
  if (!isAllowedArticleTitle(title)) throw new WikiError("Not an article", 400);
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  const s = await getJson<RawSummary>(
    `https://${safeLang}.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`,
    signal
  );
  if (s.namespace && s.namespace.id !== 0) throw new WikiError("Not an article", 400);
  const hero = bestWikiImage(s.thumbnail, s.originalimage, 1280);
  const image = bestWikiImage(s.thumbnail, s.originalimage, preferredThumbWidth());
  return {
    article: {
      id: articleId(safeLang, s.title),
      lang: safeLang,
      title: s.title,
      extract: s.extract ?? "",
      description: s.description,
      image,
      minutes: 0,
    },
    hero,
  };
}

/**
 * Semantically related articles: uses our edge-cached `/api/related` proxy in production
 * (avoiding Wikimedia's missing CORS header on `/api/rest_v1/page/related/`), falling back
 * to the CORS-enabled Action API `morelike:` search in dev or if unavailable.
 */
export async function fetchRelated(
  lang: LangCode,
  title: string,
  signal?: AbortSignal
): Promise<Article[]> {
  const safeLang = assertLang(lang);
  if (!isAllowedArticleTitle(title)) return [];
  const safe = getSettings().safeFeed;
  const minChars = safeLang === "ja" ? 50 : 90;
  const selfId = articleId(safeLang, title);

  if (import.meta.env.PROD) {
    try {
      const res = await fetch(
        `/api/related?lang=${safeLang}&title=${encodeURIComponent(title)}`,
        { signal, headers: { Accept: "application/json" } }
      );
      if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
        const data = (await res.json()) as { pages?: RawSummary[] };
        if (Array.isArray(data.pages)) {
          const thumbW = preferredThumbWidth();
          const out: Article[] = [];
          for (const p of data.pages) {
            const cleanTitle = p.title.replace(/_/g, " ");
            const extract = (p.extract ?? "").trim();
            if (!isArticleTitle(cleanTitle) || extract.length < minChars) continue;
            if (INDEXY.test(cleanTitle) || DISAMBIGUATION.test(extract.slice(0, 200))) continue;
            const rawImg = bestWikiImage(p.thumbnail, p.originalimage, thumbW);
            const article: Article = {
              id: articleId(safeLang, cleanTitle),
              lang: safeLang,
              title: p.displaytitle ? stripTags(p.displaytitle) : cleanTitle,
              extract,
              description: p.description,
              image: rawImg && !POOR_PLATE_IMG.test(rawImg.src) ? rawImg : undefined,
              minutes: 0,
            };
            if (article.id === selfId) continue;
            if (safe && isSensitiveArticle(article)) continue;
            out.push(article);
          }
          if (out.length > 0) return out;
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
    }
  }

  const data = await action<{ query?: { pages?: RawPage[] } }>(
    safeLang,
    {
      generator: "search",
      gsrsearch: `morelike:${title}`,
      gsrnamespace: 0,
      gsrlimit: 12,
      ...feedProps(),
    },
    signal
  );
  const out: Article[] = [];
  for (const p of (data.query?.pages ?? []).slice().sort(byIndex)) {
    const article = toArticle(p, safeLang);
    if (!article) continue;
    if (article.id === selfId) continue;
    if (!isArticleTitle(article.title) || article.extract.length < minChars) continue;
    if (INDEXY.test(article.title) || DISAMBIGUATION.test(article.extract.slice(0, 200))) continue;
    if (article.image && POOR_PLATE_IMG.test(article.image.src)) {
      article.image = undefined;
    }
    if (safe && isSensitiveArticle(article)) continue;
    out.push(article);
  }
  return out;
}

/** Just the opening section, which comes back in a fraction of the time of a whole long article. */
export async function fetchLeadHtml(lang: LangCode, title: string, signal?: AbortSignal): Promise<string> {
  const safeLang = assertLang(lang);
  if (!isAllowedArticleTitle(title)) throw new WikiError("Not an article", 400);
  const data = await getJson<{ parse?: { text?: string } }>(
    `https://${safeLang}.wikipedia.org/w/api.php?${new URLSearchParams({
      action: "parse",
      page: title,
      prop: "text",
      section: "0",
      redirects: "1",
      disableeditsection: "1",
      disabletoc: "1",
      format: "json",
      formatversion: "2",
      origin: "*",
    })}`,
    signal
  );
  const text = data.parse?.text;
  if (!text) throw new WikiError("No lead section");
  return text;
}

export async function fetchArticleHtml(
  lang: LangCode,
  title: string,
  signal?: AbortSignal
): Promise<string> {
  const safeLang = assertLang(lang);
  if (!isAllowedArticleTitle(title)) throw new WikiError("Not an article", 400);
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  const res = await fetchWithRetry(
    `https://${safeLang}.wikipedia.org/api/rest_v1/page/html/${slug}?redirect=true`,
    { signal }
  );
  if (!res.ok) throw new WikiError(`Wikipedia answered ${res.status}`, res.status);
  return res.text();
}

/* ───────────────────────────── Feed (Discover) ────────────────────────────── */

export interface FeedPage {
  title: string;
  displaytitle?: string;
  description?: string;
  extract?: string;
  thumbnail?: WikiImage & { source: string };
  originalimage?: WikiImage & { source: string };
  views?: number;
  rank?: number;
}

export interface FeedResponse {
  tfa?: FeedPage;
  mostread?: { date: string; articles: FeedPage[] };
  onthisday?: { text: string; year?: number; pages: FeedPage[] }[];
  news?: { story: string; links: FeedPage[] }[];
  image?: {
    title: string;
    description?: { text: string; lang: string };
    thumbnail?: WikiImage & { source: string };
    image?: WikiImage & { source: string };
    artist?: { text?: string };
    file_page?: string;
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

async function fetchFeedOn(lang: string, date: Date, signal?: AbortSignal) {
  const safeLang = assertLang(lang);
  const y = date.getUTCFullYear();
  const url = `https://${safeLang}.wikipedia.org/api/rest_v1/feed/featured/${y}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}`;
  return getJson<FeedResponse>(url, signal);
}

/** Today's featured content; prefers our 30-min edge cache in production, falls back directly to Wikimedia. */
export async function fetchFeatured(
  lang: LangCode,
  signal?: AbortSignal
): Promise<{ feed: FeedResponse; lang: LangCode; usedFallback: boolean }> {
  const safeLang = assertLang(lang);
  if (import.meta.env.PROD) {
    try {
      const res = await fetch(`/api/featured?lang=${safeLang}`, { signal });
      if (res.ok) {
        const data = (await res.json()) as { feed?: FeedResponse; lang?: LangCode; usedFallback?: boolean };
        if (data.feed && data.lang && isLang(data.lang)) {
          return { feed: data.feed, lang: data.lang, usedFallback: !!data.usedFallback };
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
    }
  }
  const attempt = async (l: LangCode) => {
    const today = new Date();
    let feed: FeedResponse | null = null;
    try {
      feed = await fetchFeedOn(l, today, signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
    }
    const yesterday = new Date(today.getTime() - 864e5);
    if (!feed || (!feed.tfa && !feed.mostread?.articles?.length)) {
      feed = await fetchFeedOn(l, yesterday, signal);
    } else if (!feed.mostread?.articles?.length) {
      // Wikipedia only publishes a day's "most read" after the day ends, so early in the UTC day today's
      // feed has no ranking. Keep today's featured content and borrow yesterday's ranking.
      try {
        const previous = await fetchFeedOn(l, yesterday, signal);
        if (previous.mostread?.articles?.length) feed = { ...feed, mostread: previous.mostread };
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
      }
    }
    return feed;
  };
  try {
    const feed = await attempt(safeLang);
    if (feed.tfa || feed.mostread?.articles?.length) {
      return { feed, lang: safeLang, usedFallback: false };
    }
  } catch (e) {
    if ((e as Error).name === "AbortError" || safeLang === "en") throw e;
  }
  if (safeLang !== "en") {
    return { feed: await attempt("en"), lang: "en", usedFallback: true };
  }
  throw new WikiError("No featured content available");
}

export function pageToArticle(p: FeedPage, lang: LangCode): Article {
  const t = p.title.replace(/_/g, " ");
  return {
    id: articleId(lang, t),
    lang,
    title: p.displaytitle ? stripTags(p.displaytitle) : t,
    extract: p.extract ?? "",
    description: p.description,
    image: p.thumbnail
      ? { src: p.thumbnail.source, width: p.thumbnail.width, height: p.thumbnail.height }
      : undefined,
    minutes: 0,
  };
}

export function stripTags(html: string) {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&#8212;|&mdash;/g, "—");
}

/**
 * Ask Wikimedia's thumbnailer for a valid standard width bucket.
 * Snaps to Wikimedia's official steps so we never trigger HTTP 400 responses,
 * and respects `maxWidth` when known to avoid illegal upscaling.
 */
export function resizeThumb(src: string, width: number, maxWidth?: number) {
  const match = src.match(/\/(\d+)px-/);
  if (!match) return src;
  if (maxWidth && maxWidth > 0 && maxWidth < WIKI_THUMB_STEPS[0]) return src;
  const target = snapWikiWidth(width, maxWidth);
  return src.replace(/\/(\d+)px-/, `/${target}px-`);
}

/** True only for HTTPS Wikimedia / Wikipedia URLs. */
export function isWikimediaUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && (u.hostname.endsWith(".wikimedia.org") || u.hostname.endsWith(".wikipedia.org"));
  } catch {
    return false;
  }
}
