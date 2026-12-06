/**
 * Thin client for the public Wikimedia APIs. Everything here is CORS-enabled
 * (`origin=*`), needs no key, and is cancellable through an AbortSignal.
 */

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

export interface WikiImage {
  src: string;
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
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  return `https://${lang}${mobile ? ".m" : ""}.wikipedia.org/wiki/${slug}`;
}

/** Roughly how long the full article takes to read, from its wikitext size. */
export function estimateMinutes(bytes: number | undefined, lang: string) {
  if (!bytes || bytes <= 0) return 0;
  if (lang === "ja") {
    // ~3 bytes per character, ~60% of wikitext is prose, ~500 chars per minute.
    return Math.max(1, Math.round((bytes / 3) * 0.6 / 500));
  }
  // ~6 bytes per word incl. markup; ~55% is prose; 230 wpm.
  return Math.max(1, Math.round(((bytes * 0.55) / 6) / 230));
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

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new WikiError(`Wikipedia answered ${res.status}`, res.status);
  return (await res.json()) as T;
}

export async function action<T>(lang: string, params: Params, signal?: AbortSignal) {
  const qs = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
  });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.set(k, String(v));
  }
  return getJson<T>(`https://${lang}.wikipedia.org/w/api.php?${qs}`, signal);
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

/**
 * One request for a whole batch of random articles with images, descriptions,
 * extracts and size, instead of two requests (one of them a full HTML page)
 * per article.
 */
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
      prop: "extracts|pageimages|description|info",
      exintro: 1,
      explaintext: 1,
      exsentences: 4,
      exlimit: "max",
      piprop: "thumbnail",
      pithumbsize: 1280,
      pilimit: "max",
    },
    signal
  );
  return feedWorthy(data.query?.pages ?? [], lang);
}

/** Titles that are lists, year pages or other index-like pages, per edition. */
const INDEXY =
  /^(List of|Lists of|Index of|Outline of|Timeline of|Liste |Lista |Elenco |Anexo:|Cronologia |Cronología |Chronologie |Zeitleiste |Übersicht |Wikipedia|Portal:|Category:|一覧|年表|\d{3,4}( in |年|$)|\d{4}[–-]\d{2,4} )/i;
const LISTY_EXTRACT = /^(This (is a )?list|The following is a list|Esta es una lista|Voici une liste|Dies ist eine Liste|Questa è una lista)/i;

/**
 * Pages that make a good full-screen plate: real text, no disambiguations or
 * lists, and a preference for ones with a photograph (image-less pages are
 * thinned out so the feed stays visual).
 */
export function feedWorthy(pages: RawPage[], lang: LangCode): Article[] {
  const out: Article[] = [];
  for (const page of pages.slice().sort(byIndex)) {
    const article = toArticle(page, lang);
    if (!article) continue;
    if (article.extract.length < 120) continue;
    if (INDEXY.test(article.title) || LISTY_EXTRACT.test(article.extract)) continue;
    if (DISAMBIGUATION.test(article.extract.slice(0, 200))) continue;
    if (!article.image) {
      // Text-only pages look bad as plates, so only a rare one makes it.
      if (article.extract.length < 360) continue;
      if (Math.random() < 0.93) continue;
    }
    out.push(article);
  }
  return out;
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
      pithumbsize: 320,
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

/* ───────────────────────────── Summary + full article ─────────────────────── */

interface RawSummary {
  title: string;
  displaytitle?: string;
  description?: string;
  extract?: string;
  thumbnail?: WikiImage & { source: string };
  originalimage?: WikiImage & { source: string };
  type?: string;
}

export interface ArticleDetail {
  article: Article;
  /** Large lead image for the reader header. */
  hero?: WikiImage;
  html: string;
}

export async function fetchSummary(
  lang: LangCode,
  title: string,
  signal?: AbortSignal
): Promise<{ article: Article; hero?: WikiImage }> {
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  const s = await getJson<RawSummary>(
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`,
    signal
  );
  const img = s.thumbnail;
  const hero = s.originalimage ?? s.thumbnail;
  return {
    article: {
      id: articleId(lang, s.title),
      lang,
      title: s.title,
      extract: s.extract ?? "",
      description: s.description,
      image: img ? { src: img.source, width: img.width, height: img.height } : undefined,
      minutes: 0,
    },
    hero: hero ? { src: hero.source, width: hero.width, height: hero.height } : undefined,
  };
}

/** Just the opening section, which comes back in a fraction of the time of a whole long article. */
export async function fetchLeadHtml(lang: LangCode, title: string, signal?: AbortSignal): Promise<string> {
  const data = await getJson<{ parse?: { text?: string } }>(
    `https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({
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
  const slug = encodeURIComponent(title.replace(/ /g, "_"));
  const res = await fetch(
    `https://${lang}.wikipedia.org/api/rest_v1/page/html/${slug}?redirect=true`,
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

const NON_ARTICLE = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Category:|Template:|Talk:|Special%3A|Spécial:|Especial:|Spezial:|特別:)/i;

export function isArticleTitle(title: string) {
  return !NON_ARTICLE.test(title) && !/^(Main Page|Pagina principale|Hauptseite|Accueil|Portada|Página principal|メインページ)$/i.test(title);
}

const pad = (n: number) => String(n).padStart(2, "0");

async function fetchFeedOn(lang: string, date: Date, signal?: AbortSignal) {
  const y = date.getUTCFullYear();
  const url = `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${y}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}`;
  return getJson<FeedResponse>(url, signal);
}

/** Today's featured content; tries yesterday when today's isn't published yet. */
export async function fetchFeatured(
  lang: LangCode,
  signal?: AbortSignal
): Promise<{ feed: FeedResponse; lang: LangCode; usedFallback: boolean }> {
  const attempt = async (l: LangCode) => {
    const today = new Date();
    let feed: FeedResponse | null = null;
    try {
      feed = await fetchFeedOn(l, today, signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
    }
    if (!feed || (!feed.tfa && !feed.mostread?.articles?.length)) {
      const yesterday = new Date(today.getTime() - 864e5);
      feed = await fetchFeedOn(l, yesterday, signal);
    }
    return feed;
  };
  try {
    const feed = await attempt(lang);
    if (feed.tfa || feed.mostread?.articles?.length) {
      return { feed, lang, usedFallback: false };
    }
  } catch (e) {
    if ((e as Error).name === "AbortError" || lang === "en") throw e;
  }
  if (lang !== "en") {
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
  return html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}

/** Ask Wikimedia's thumbnailer for a different width of the same image. */
export function resizeThumb(src: string, width: number) {
  return src.replace(/\/(\d+)px-/, (_, w: string) => (Number(w) >= width ? `/${w}px-` : `/${width}px-`));
}
