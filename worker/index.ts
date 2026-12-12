/**
 * Scroll Cloudflare Worker:
 * - Static SPA pages with security headers & 103 Early Hints preload
 * - Edge-cached Dynamic OG cards for social crawlers (24h Cache API)
 * - Edge-cached generated 1200x630 article share cards `/api/card` (PNG via satori + resvg-wasm, 30d Cache API)
 * - Edge-cached Wikimedia Featured Feed proxy `/api/featured` (30m Cache API)
 * - Edge-cached Wikimedia Related Pages proxy `/api/related` (24h Cache API)
 * - D1-backed Anonymous Crowd Pulse `/api/pulse` (5m edge cache on reads)
 *
 * Static assets (`/assets/*`, `/index/*`, fonts, icons, `/sw.js`) bypass this
 * Worker completely via `wrangler.jsonc` `run_worker_first` + `public/_headers`.
 */
import { TOPICS } from "../src/lib/topics";

interface D1Result<T = Record<string, unknown>> {
  results: T[];
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

interface Fetcher {
  fetch(request: Request | string): Promise<Response>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface CfCacheStorage {
  default: Cache;
}

export interface Env {
  ASSETS: Fetcher;
  PULSE_DB?: D1Database;
  /**
   * Set to "1" to serve the generated /api/card share images. Off by default: drawing one needs far more
   * CPU than the Workers Free plan allows (error 1102), so only turn this on with the Workers Paid plan.
   */
  SHARE_CARDS?: string;
}

const LANGS = new Set(["en", "es", "fr", "de", "pt", "it", "ja"]);
const NON_ARTICLE_NS =
  /^(Main_Page|Special|Spécial|Especial|Spezial|特別|Wikipedia|Wikipédia|ウィキペディア|Portal|File|Image|Help|Category|Template|Talk|User|Draft|Module):/i;
// Link-preview fetchers only. Googlebot/Bingbot are deliberately absent so search engines keep getting the SPA.
// `Pinterest` is scoped to the crawler UA (`Pinterest/0.x`, `Pinterestbot`) because Pinterest's in-app browser
// UA also contains "Pinterest". `Line/` is omitted: LINE's previews arrive as `facebookexternalhit;line-poker`
// (already matched) while LINE's in-app browser UA contains `Line/`, and those users need the real SPA.
const CRAWLER_UA =
  /(Twitterbot|facebookexternalhit|Facebot|WhatsApp|Discordbot|Slackbot|LinkedInBot|TelegramBot|Applebot|iMessage|Pinterestbot|Pinterest\/0|Embedly|Quora Link Preview|Redditbot|Bluesky|Mastodon|Signal|SkypeUriPreview|Microsoft Teams|Viber|Synapse|Google-PageRenderer|GoogleChat|Iframely|Tumblr|Flipboard)/i;

/** og:locale per supported language (keys mirror LANGS). */
const OG_LOCALES: Record<string, string> = {
  en: "en_US",
  es: "es_ES",
  fr: "fr_FR",
  de: "de_DE",
  pt: "pt_PT",
  it: "it_IT",
  ja: "ja_JP",
};
const RASTER_EXT = /\.(?:jpe?g|png|webp|gif)$/i;
const WIKI_THUMB_STEPS = [250, 330, 500, 960, 1280];
const SUMMARY_TIMEOUT_MS = 2500;
const DEFAULT_TITLE = "Scroll — Wikipedia, one screen at a time";
const DEFAULT_DESC =
  "A full-screen Wikipedia feed that learns your taste on your device. Read without losing your place, or finish with Today’s five. Free, no account.";
// public/scroll-og.png is 1200x630.
const DEFAULT_IMG_W = 1200;
const DEFAULT_IMG_H = 630;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const WEIGHTS: Record<string, number> = {
  save: 3,
  read: 2,
  dwell: 1,
  skip: -0.5,
  less: -2.5,
};

const SITE_URL = "https://scroll.alexspark.es";
const DEFAULT_IMG = `${SITE_URL}/scroll-og.png`;
const UA = "ScrollEdge/1.0 (https://scroll.alexspark.es; MIT)";

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.wikimedia.org https://*.wikipedia.org https://tile.openstreetmap.org; connect-src 'self' https://en.wikipedia.org https://es.wikipedia.org https://fr.wikipedia.org https://de.wikipedia.org https://pt.wikipedia.org https://it.wikipedia.org https://ja.wikipedia.org https://*.wikimedia.org; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

function edgeCache(): Cache | null {
  const cs = (globalThis as unknown as { caches?: CfCacheStorage }).caches;
  return cs?.default ?? null;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function json(data: unknown, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cache,
      ...SECURITY_HEADERS,
    },
  });
}

function parseRef(raw: string | null): { lang: string; title: string } | null {
  if (!raw) return null;
  const i = raw.indexOf(":");
  if (i < 1) return null;
  const lang = raw.slice(0, i);
  const title = raw.slice(i + 1).trim();
  if (!LANGS.has(lang) || !title || title.length > 255 || title === "." || title === ".." || /[|#\r\n\0]/.test(title)) {
    return null;
  }
  if (NON_ARTICLE_NS.test(title)) return null;
  return { lang, title };
}

interface WikiImage {
  src: string;
  width: number;
  height: number;
}

interface WikiSummary {
  title: string;
  description: string;
  /** Wikipedia's own one-line description ("Capital of Japan"); empty when the article has none. */
  short: string;
  lang: string;
  image: WikiImage | null;
}

/**
 * Pick a share image from a REST summary: the thumbnail rewritten to a social-sized Wikimedia bucket
 * (never `originalimage`, which can be multi-MB, a portrait crop or a non-raster format). Query strings
 * and fragments are dropped, only https Wikimedia hosts and raster extensions are accepted.
 */
function pickSummaryImage(data: {
  thumbnail?: { source?: string; width?: number; height?: number };
  originalimage?: { width?: number; height?: number };
}): WikiImage | null {
  const thumb = data.thumbnail;
  if (!thumb?.source) return null;
  let u: URL;
  try {
    u = new URL(thumb.source);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !/^(?:upload|thumb)\.wikimedia\.org$/.test(u.hostname)) return null;
  u.search = "";
  u.hash = "";
  if (!RASTER_EXT.test(u.pathname)) return null;

  const tw = thumb.width ?? 0;
  const th = thumb.height ?? 0;
  const ow = data.originalimage?.width ?? 0;
  const oh = data.originalimage?.height ?? 0;
  const [rw, rh] = ow > 0 && oh > 0 ? [ow, oh] : [tw, th];
  if (!(rw > 0 && rh > 0)) return null;

  // Largest standard bucket <= min(1280, original width); PNG/GIF capped at 960 to keep file sizes down.
  const cap = Math.min(/\.(?:png|gif)$/i.test(u.pathname) ? 960 : 1280, ow > 0 ? ow : 0);
  const bucket = WIKI_THUMB_STEPS.filter((s) => s <= cap).pop();
  const rewritten = bucket ? u.pathname.replace(/(\d+)px-([^/]*)$/, `${bucket}px-$2`) : u.pathname;
  if (bucket && rewritten !== u.pathname && /\/thumb\//.test(u.pathname)) {
    u.pathname = rewritten;
    return { src: u.toString(), width: bucket, height: Math.max(1, Math.round((bucket * rh) / rw)) };
  }
  if (tw > 0 && th > 0) return { src: u.toString(), width: tw, height: th };
  return null;
}

/** ~200 chars of the extract, cut on a sentence (else word) boundary with an ellipsis when truncated. */
function previewText(extract: string | undefined, description: string | undefined): string {
  const MAX = 200;
  const text = (extract ?? "").replace(/\s+/g, " ").trim();
  if (!text) return (description ?? "").replace(/\s+/g, " ").trim().slice(0, MAX);
  if (text.length <= MAX) return text;
  const head = text.slice(0, MAX);
  let end = -1;
  for (const m of head.matchAll(/[.!?。！？](?=\s|$)/g)) end = m.index!;
  if (end >= 80) return head.slice(0, end + 1);
  const sp = head.lastIndexOf(" ");
  let cut = sp >= 80 ? head.slice(0, sp) : head.slice(0, MAX - 1);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut.replace(/[\s,;:–—-]+$/, "")}…`;
}

/** Returns null on ANY failure (network, timeout, non-200, non-article) so callers never cache a degraded card. */
async function fetchWikiSummary(lang: string, title: string): Promise<WikiSummary | null> {
  try {
    const slug = encodeURIComponent(title.replace(/ /g, "_"));
    const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`, {
      headers: { Accept: "application/json", "User-Agent": UA },
      signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string; width?: number; height?: number };
      originalimage?: { source?: string; width?: number; height?: number };
      namespace?: { id?: number };
    };
    if (data.namespace && data.namespace.id !== 0) return null;
    return {
      title: data.title || title,
      description: previewText(data.extract, data.description) || DEFAULT_DESC,
      short: (data.description ?? "").replace(/\s+/g, " ").trim(),
      lang,
      image: pickSummaryImage(data),
    };
  } catch {
    return null;
  }
}

const OG_TRAIL_MAX = 12;
const OG_ITEMS_MAX = 30;
const OG_TASTE_RE = /^scroll1\.[A-Za-z0-9_-]{1,500}$/;
/** Stands in for the share URL inside cached card HTML, so the cache entry doesn't depend on it. */
const OG_URL_TOKEN = "__OG_SHARE_URL__";

/** `lang:Title|lang:Title|...` as the client writes it: at most `max` entries, invalid ones dropped, titles trimmed. */
function parseRefList(raw: string | null, max: number): { lang: string; title: string }[] {
  return (raw ?? "")
    .slice(0, 4096)
    .split("|", max)
    .map((s) => parseRef(s))
    .filter((x): x is { lang: string; title: string } => x !== null);
}

const refKey = (r: { lang: string; title: string }) => `${r.lang}:${r.title}`;

/**
 * Two normalised query strings for a card request. Junk params and malformed values never reach either one.
 * - `key`: ONLY what changes the rendered card (this is the 24h edge-cache key). `/mix?taste=` and `/topic?t=`
 *   don't affect the card at all, and `/saved` only uses the list name and the first item, so none of those
 *   can be varied to mint cache entries.
 * - `share`: what a real share link carries (full item list, taste code, ...), used for `og:url`.
 */
function ogQuery(url: URL, path: string): { key: string; share: string } {
  const sp = url.searchParams;
  const key = new URLSearchParams();
  const share = new URLSearchParams();
  const read = parseRef(sp.get("read") ?? sp.get("a"));
  // A valid `read=` wins over every other param in the card, so those never belong in the key.
  const forKey = (k: string, v: string) => {
    if (!read) key.set(k, v);
  };
  const both = (k: string, v: string) => {
    forKey(k, v);
    share.set(k, v);
  };
  if (read) {
    key.set("read", refKey(read));
    share.set("read", refKey(read));
  }
  if (path === "/page") {
    const p = parseRef(sp.get("p"));
    if (p) both("p", refKey(p));
  } else if (path === "/trail") {
    const stops = parseRefList(sp.get("p"), OG_TRAIL_MAX);
    if (stops.length > 0) both("p", stops.map(refKey).join("|"));
  } else if (path === "/saved") {
    const list = sp.get("list")?.trim().slice(0, 40);
    const items = parseRefList(sp.get("items"), OG_ITEMS_MAX);
    if (list) {
      both("list", list);
      if (items.length > 0) forKey("items", refKey(items[0]));
    }
    if (items.length > 0) share.set("items", items.map(refKey).join("|"));
  } else if (path === "/topic") {
    const t = sp.get("t") ?? "";
    if (TOPICS.some((x) => x.id === t)) share.set("t", t);
  } else if (path === "/mix") {
    const taste = sp.get("taste") ?? "";
    if (OG_TASTE_RE.test(taste)) share.set("taste", taste);
  }
  const q = (p: URLSearchParams) => {
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  return { key: q(key), share: q(share) };
}

async function handleOg(url: URL, ctx: ExecutionContext, method = "GET", cards = false): Promise<Response> {
  const isHead = method === "HEAD";
  const finish = (res: Response) =>
    isHead ? new Response(null, { status: res.status, headers: res.headers }) : res;

  const path = url.pathname || "/";
  const { key: keyQuery, share: shareQuery } = ogQuery(url, path);
  const shareUrl = `${SITE_URL}${path}${shareQuery}`;
  // Cached HTML carries OG_URL_TOKEN instead of the share URL; fill it in per request.
  const withShareUrl = (html: string) => html.replaceAll(OG_URL_TOKEN, () => esc(shareUrl));
  const cache = edgeCache();
  const cacheKey = new Request(`https://og.scroll.internal/v3${cards ? "c" : ""}${path}${keyQuery}`, { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.delete("content-length");
      return finish(new Response(withShareUrl(await hit.text()), { status: hit.status, headers }));
    }
  }

  let title = DEFAULT_TITLE;
  let description = DEFAULT_DESC;
  let image: WikiImage = { src: DEFAULT_IMG, width: DEFAULT_IMG_W, height: DEFAULT_IMG_H };
  let imageAlt = DEFAULT_TITLE;
  let lang = "en";
  // Article refs get a generated 1200x630 Scroll card (see handleCard), which is always the large format.
  let generated = false;
  let isArticle = false;
  // Set when an upstream summary fetch failed: the (default) card is served briefly and never cached.
  let degraded = false;

  const readRef = parseRef(url.searchParams.get("read") ?? url.searchParams.get("a"));
  const pageRef = parseRef(url.searchParams.get("p"));

  if (readRef || (path === "/page" && pageRef)) {
    const ref = (readRef ?? pageRef)!;
    const summary = await fetchWikiSummary(ref.lang, ref.title);
    if (summary) {
      title = `${summary.title} — Scroll`;
      description = summary.description;
      lang = summary.lang;
      if (cards) {
        image = { src: cardUrl(ref), width: DEFAULT_IMG_W, height: DEFAULT_IMG_H };
        imageAlt = `${summary.title}${summary.short ? ` — ${summary.short}` : ""} · Scroll`;
        generated = true;
      } else if (summary.image) {
        image = summary.image;
        imageAlt = summary.title;
      }
      isArticle = true;
    } else {
      degraded = true;
    }
  } else if (path === "/trail") {
    const stops = parseRefList(url.searchParams.get("p"), OG_TRAIL_MAX);
    if (stops.length > 0) {
      title = `Rabbit hole: ${stops[0].title} → ${stops[stops.length - 1].title} — Scroll`;
      description = stops.map((s) => s.title).join(" → ").slice(0, 200);
      const firstSummary = await fetchWikiSummary(stops[0].lang, stops[0].title);
      if (firstSummary) {
        if (firstSummary.image) {
          image = firstSummary.image;
          imageAlt = firstSummary.title;
        }
      } else {
        degraded = true;
      }
    }
  } else if (path === "/saved") {
    const name = url.searchParams.get("list")?.trim().slice(0, 40);
    const firstItem = parseRefList(url.searchParams.get("items"), OG_ITEMS_MAX)[0];
    if (name) {
      title = `${name} — Scroll Collection`;
      description = "Swipe through a curated Wikipedia collection on Scroll.";
      if (firstItem) {
        const s = await fetchWikiSummary(firstItem.lang, firstItem.title);
        if (s) {
          if (s.image) {
            image = s.image;
            imageAlt = s.title;
          }
        } else {
          degraded = true;
        }
      }
    }
  } else if (path === "/daily") {
    title = "Today’s Five — Scroll";
    description = "Five curated Wikipedia articles and a quick daily trivia recap. Play today’s edition.";
  }

  // Portrait/square crops look wrong in a large card; the small "summary" card frames them properly.
  const card = generated || image.width / image.height >= 1.3 ? "summary_large_image" : "summary";
  const locale = OG_LOCALES[lang] ?? "en_US";
  const canonical = OG_URL_TOKEN;
  const html = `<!doctype html>
<html lang="${esc(lang)}">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:site_name" content="Scroll" />
  <meta property="og:type" content="${isArticle ? "article" : "website"}" />
  <meta property="og:locale" content="${esc(locale)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image.src)}" />
  <meta property="og:image:width" content="${image.width}" />
  <meta property="og:image:height" content="${image.height}" />
  <meta property="og:image:alt" content="${esc(imageAlt)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta name="twitter:card" content="${card}" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image.src)}" />
  <meta name="twitter:image:alt" content="${esc(imageAlt)}" />
</head>
<body>
  <p><a href="${esc(canonical)}">${esc(title)}</a></p>
</body>
</html>`;

  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": degraded ? "public, max-age=60" : "public, max-age=3600, s-maxage=86400",
    ...SECURITY_HEADERS,
  };
  if (cache && !degraded) ctx.waitUntil(cache.put(cacheKey, new Response(html, { status: 200, headers })));
  return finish(new Response(withShareUrl(html), { status: 200, headers }));
}

/** URL of the generated share card for an article; this is the only place its canonical form is built. */
function cardUrl(ref: { lang: string; title: string }): string {
  const read = encodeURIComponent(`${ref.lang}:${ref.title.replace(/ /g, "_")}`).replace(/%3A/g, ":");
  return `${SITE_URL}/api/card?read=${read}`;
}

// Bump to retire every cached card after a design change (the HTML in handleOg points at the same URL).
const CARD_VERSION = 1;
const CARD_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const CARD_PHOTO_TIMEOUT_MS = 4000;
const CARD_PHOTO_HOST = /^(?:upload|thumb)\.wikimedia\.org$/;
const CARD_CACHE_OK = "public, max-age=604800, s-maxage=2592000";
// A card drawn without the photo it should have had (photo fetch failed): short-lived, never put in the edge cache.
const CARD_CACHE_DEGRADED = "public, max-age=300";

const CARD_HEADERS: Record<string, string> = {
  "Content-Type": "image/png",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "cross-origin",
};

function cardFallback(): Response {
  // Rendering or an upstream failed: send the static dark card, and let nothing remember that.
  return new Response(null, { status: 302, headers: { Location: DEFAULT_IMG, "Cache-Control": "no-store" } });
}

/** Sniff the bytes, not the Content-Type: only formats resvg decodes. */
function imageMime(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

/**
 * The article photo as a `data:` URI, or null on ANY problem. Https Wikimedia hosts only (checked again on
 * every redirect hop, so a redirect can't be used to reach anything else), a hard timeout, and a byte cap
 * enforced while streaming so a missing or lying Content-Length can't blow the budget.
 */
async function fetchCardPhoto(src: string): Promise<string | null> {
  try {
    let u = new URL(src);
    for (let hop = 0; hop < 3; hop++) {
      if (u.protocol !== "https:" || !CARD_PHOTO_HOST.test(u.hostname) || u.port || u.username || u.password) return null;
      const res = await fetch(u, {
        headers: { "User-Agent": UA, Accept: "image/jpeg,image/png,image/webp,image/gif" },
        redirect: "manual",
        signal: AbortSignal.timeout(CARD_PHOTO_TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) return null;
        u = new URL(loc, u);
        continue;
      }
      if (!res.ok || !res.body) return null;
      if (Number(res.headers.get("content-length")) > CARD_PHOTO_MAX_BYTES) {
        await res.body.cancel();
        return null;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > CARD_PHOTO_MAX_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
      const mime = imageMime(bytes);
      if (!mime) return null;
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `data:${mime};base64,${btoa(bin)}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Not every lead image deserves a full-bleed 1200x630: SVG renders (maps, flags, logos: transparent, flat) and
 * tiny images (blown up 3-4x they are mush) get the typographic card instead.
 */
function cardWorthyImage(img: WikiImage): boolean {
  return img.width >= 500 && !/\.svg\//i.test(img.src);
}

/** Short, single-line context for the card: Wikipedia's own description, else the extract's first sentence. */
function cardLine(s: WikiSummary): string {
  if (s.short) return s.short;
  const m = /^.{20,}?[.!?。！？](?=\s|$)/.exec(s.description);
  return (m ? m[0] : s.description).slice(0, 160);
}

/**
 * `GET /api/card?read=<lang>:<Title>`: the 1200x630 dark Scroll share card for one article (see worker/card.ts).
 * - Only a valid `read` ref is looked at, and the cache key is the canonical ref alone, so junk params and
 *   alternate spellings can't mint cache entries.
 * - Bad input is a 400 before anything is fetched or rendered. An upstream or render failure is a short,
 *   uncached 302 to the static card, so a broken render degrades to the old preview instead of an error.
 */
async function handleCard(url: URL, ctx: ExecutionContext, method = "GET", enabled = false): Promise<Response> {
  const isHead = method === "HEAD";
  if (method !== "GET" && !isHead) {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  const finish = (res: Response) => (isHead ? new Response(null, { status: res.status, headers: res.headers }) : res);

  // Off unless SHARE_CARDS=1 (see Env): the static card stands in, so nothing breaks on the Free plan.
  if (!enabled) return Response.redirect(DEFAULT_IMG, 302);

  const ref = parseRef(url.searchParams.get("read"));
  if (!ref) {
    return new Response("bad ref", { status: 400, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  }

  const cache = edgeCache();
  const cacheKey = new Request(
    `https://card.scroll.internal/v${CARD_VERSION}/${ref.lang}/${encodeURIComponent(ref.title.replace(/ /g, "_"))}`,
    { method: "GET" },
  );
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return finish(hit);
  }

  const summary = await fetchWikiSummary(ref.lang, ref.title);
  if (!summary) return finish(cardFallback());

  let photo: { uri: string } | null = null;
  let photoFailed = false;
  if (summary.image && cardWorthyImage(summary.image)) {
    const uri = await fetchCardPhoto(summary.image.src);
    if (uri) photo = { uri };
    else photoFailed = true;
  }

  let png: Uint8Array<ArrayBuffer>;
  try {
    const { renderCard } = await import("./card");
    png = await renderCard({ title: summary.title, description: cardLine(summary), photo, lang: summary.lang });
  } catch (e) {
    console.error("card render failed", ref.lang, ref.title, e instanceof Error ? e.stack : e);
    return finish(cardFallback());
  }

  const headers = { ...CARD_HEADERS, "Cache-Control": photoFailed ? CARD_CACHE_DEGRADED : CARD_CACHE_OK };
  if (cache && !photoFailed) ctx.waitUntil(cache.put(cacheKey, new Response(png, { status: 200, headers })));
  return finish(new Response(png, { status: 200, headers }));
}

const pad = (n: number) => String(n).padStart(2, "0");

async function fetchWikiFeatured(lang: string, date: Date): Promise<Record<string, unknown> | null> {
  const y = date.getUTCFullYear();
  const url = `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${y}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA } });
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Edge-cached Wikimedia Featured Feed proxy (30-min TTL).
 * 100,000 users share 1 Wikimedia fetch every 30 mins per language instead of
 * hammering Wikimedia from every mobile IP.
 */
async function handleFeatured(url: URL, ctx: ExecutionContext): Promise<Response> {
  const lang = url.searchParams.get("lang") ?? "en";
  if (!LANGS.has(lang)) return json({ error: "bad lang" }, 400);

  const cache = edgeCache();
  const today = new Date();
  const dayStamp = `${today.getUTCFullYear()}-${pad(today.getUTCMonth() + 1)}-${pad(today.getUTCDate())}`;
  const cacheKey = new Request(`https://featured.scroll.internal/${lang}/${dayStamp}`, { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const attempt = async (l: string) => {
    let feed = await fetchWikiFeatured(l, today).catch(() => null);
    const hasData = (f: Record<string, unknown> | null) =>
      !!f && (!!f.tfa || ((f.mostread as { articles?: unknown[] } | undefined)?.articles?.length ?? 0) > 0);
    const hasMostRead = (f: Record<string, unknown> | null) =>
      ((f?.mostread as { articles?: unknown[] } | undefined)?.articles?.length ?? 0) > 0;
    const yesterday = new Date(today.getTime() - 864e5);
    if (!hasData(feed)) {
      feed = await fetchWikiFeatured(l, yesterday).catch(() => null);
    } else if (!hasMostRead(feed)) {
      // Wikipedia publishes a day's "most read" only after the day ends, so for the first hours of every
      // UTC day today's feed has the featured article but no ranking. Borrow yesterday's ranking
      // rather than showing no "Most read" at all.
      const previous = await fetchWikiFeatured(l, yesterday).catch(() => null);
      if (previous && hasMostRead(previous)) feed = { ...feed, mostread: previous.mostread };
    }
    return hasData(feed) ? feed : null;
  };

  let feed = await attempt(lang);
  let resolvedLang = lang;
  let usedFallback = false;
  if (!feed && lang !== "en") {
    feed = await attempt("en");
    resolvedLang = "en";
    usedFallback = true;
  }
  if (!feed) return json({ error: "unavailable" }, 502);

  const response = json(
    { feed, lang: resolvedLang, usedFallback },
    200,
    "public, max-age=600, s-maxage=1800, stale-while-revalidate=3600"
  );
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

/**
 * Edge-cached Wikimedia Related Pages proxy (24h TTL).
 * Eliminates Wikimedia's missing CORS header on `/api/rest_v1/page/related/{slug}`.
 */
async function handleRelated(url: URL, ctx: ExecutionContext): Promise<Response> {
  const lang = url.searchParams.get("lang") ?? "";
  const title = url.searchParams.get("title") ?? "";
  if (!LANGS.has(lang)) return json({ error: "bad lang" }, 400);
  const ref = parseRef(`${lang}:${title}`);
  if (!ref) return json({ error: "bad title" }, 400);

  const cache = edgeCache();
  const cacheKey = new Request(
    `https://related.scroll.internal/${lang}/${encodeURIComponent(ref.title)}`,
    { method: "GET" }
  );
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  try {
    const slug = encodeURIComponent(ref.title.replace(/ /g, "_"));
    const res = await fetch(`https://${ref.lang}.wikipedia.org/api/rest_v1/page/related/${slug}`, {
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) {
      return json({ pages: [] }, 200, "public, max-age=300, s-maxage=300");
    }
    const data = (await res.json()) as { pages?: unknown };
    const response = json(
      { pages: Array.isArray(data.pages) ? data.pages : [] },
      200,
      "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400"
    );
    if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch {
    return json({ pages: [] }, 200, "public, max-age=300, s-maxage=300");
  }
}

/**
 * A pool of random articles for one interest, in one cached response. Wikipedia's random topic search
 * is slow (~1s+), so the edge runs it a few times in parallel, merges the results and shares them for a
 * few minutes; the client shuffles the pool and only goes back to Wikipedia once it runs dry.
 */
async function handleTopic(url: URL, ctx: ExecutionContext): Promise<Response> {
  const lang = url.searchParams.get("lang") ?? "";
  const topic = url.searchParams.get("t") ?? "";
  const def = TOPICS.find((x) => x.id === topic);
  if (!LANGS.has(lang) || !def) return json({ error: "bad request" }, 400);

  const cache = edgeCache();
  const cacheKey = new Request(`https://topic.scroll.internal/${lang}/${topic}`, { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const one = async () => {
    const qs = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "search",
      gsrsearch: `articletopic:${def.search}`,
      gsrnamespace: "0",
      gsrsort: "random",
      gsrlimit: "20",
      prop: "extracts|pageimages|description|info",
      exintro: "1",
      explaintext: "1",
      exsentences: "4",
      exlimit: "max",
      piprop: "thumbnail",
      pithumbsize: "960",
      pilimit: "max",
    });
    const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs}`, {
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) return [] as Record<string, unknown>[];
    const data = (await res.json()) as { query?: { pages?: Record<string, unknown>[] } };
    return data.query?.pages ?? [];
  };

  try {
    const batches = await Promise.all([one(), one(), one()].map((p) => p.catch(() => [] as Record<string, unknown>[])));
    const seen = new Set<unknown>();
    const pages = batches.flat().filter((p) => {
      if (seen.has(p.pageid)) return false;
      seen.add(p.pageid);
      return true;
    });
    if (pages.length === 0) return json({ pages: [] }, 200, "public, max-age=30");
    const response = json({ pages }, 200, "public, max-age=120, s-maxage=240, stale-while-revalidate=600");
    if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch {
    return json({ pages: [] }, 200, "public, max-age=30");
  }
}

const PULSE_MAX_BODY = 8 * 1024;
const PULSE_MAX_EVENTS = 12;

/** True for requests that a browser says (or whose Origin shows) came from another site. No headers at all = allowed (curl, old browsers). */
function isCrossSiteRequest(req: Request, url: URL): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== url.host) return true;
    } catch {
      return true; // `Origin: null` (sandboxed/opaque contexts) or garbage
    }
  }
  return false;
}

function isJsonContentType(req: Request): boolean {
  return (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() === "application/json";
}

/** Reads a request body as text, giving up (null) as soon as it exceeds `max` bytes, without buffering the rest. */
async function readCappedText(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** A real YYYY-MM-DD within one UTC day of now (players' local "today" can be a day either side of UTC's). */
function isPulseDay(day: string, now: number): boolean {
  if (!DAY_RE.test(day)) return false;
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== day) return false;
  const todayUtc = Math.floor(now / 864e5) * 864e5;
  return Math.abs(t - todayUtc) <= 864e5;
}

async function handlePulse(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const db = env.PULSE_DB;
  if (!db) return json({ configured: false }, 200);

  if (req.method === "GET") {
    const op = url.searchParams.get("op");
    const lang = url.searchParams.get("lang") ?? "en";
    if (op !== "top" || !LANGS.has(lang)) return json({ error: "bad request" }, 400);
    // Integer + clamped BEFORE it reaches the cache key, so `1.0001`/`1e0`/`+1` can't mint extra keys.
    const asked = Math.trunc(Number(url.searchParams.get("limit")));
    const limit = Math.min(20, Math.max(1, Number.isFinite(asked) && asked !== 0 ? asked : 6));

    const cache = edgeCache();
    const cacheKey = new Request(`https://pulse.scroll.internal/top/${lang}/${limit}`, { method: "GET" });
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    }

    const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 14;
    try {
      const { results } = await db
        .prepare(
          "SELECT title FROM article_scores WHERE lang = ? AND score >= 3 AND updated_at >= ? ORDER BY score DESC LIMIT ?"
        )
        .bind(lang, cutoff, limit)
        .all<{ title: string }>();
      const response = json(
        { configured: true, titles: results.map((r) => r.title) },
        200,
        "public, max-age=300, s-maxage=300"
      );
      if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch {
      return json({ configured: true, titles: [] }, 200);
    }
  }

  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  // Writes are first-party only: a third-party page must not be able to fire a "simple" (no-preflight)
  // cross-site POST that mutates D1.
  if (isCrossSiteRequest(req, url)) return json({ error: "forbidden" }, 403);
  if (!isJsonContentType(req)) return json({ error: "unsupported media type" }, 415);

  const text = await readCappedText(req, PULSE_MAX_BODY);
  if (text === null) return json({ error: "payload too large" }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid json" }, 400);
  const body = parsed as Record<string, unknown>;

  if (body.op === "events" && Array.isArray(body.events)) {
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [];
    for (const raw of body.events.slice(0, PULSE_MAX_EVENTS)) {
      if (!raw || typeof raw !== "object") continue;
      const ev = raw as Record<string, unknown>;
      const lang = typeof ev.lang === "string" ? ev.lang : "";
      // Same article-title rules as every other endpoint (no `|`/`#`/control chars, no Special:/File:/... namespaces).
      const ref = typeof ev.title === "string" ? parseRef(`${lang}:${ev.title}`) : null;
      // hasOwn: plain `WEIGHTS[kind]` also resolves inherited keys such as "toString" (a function D1 can't bind).
      const delta = typeof ev.kind === "string" && Object.hasOwn(WEIGHTS, ev.kind) ? WEIGHTS[ev.kind] : undefined;
      if (!ref || ref.title.length > 200 || delta === undefined) continue;
      stmts.push(
        db
          .prepare(
            "INSERT INTO article_scores (lang, title, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(lang, title) DO UPDATE SET score = score + excluded.score, updated_at = excluded.updated_at"
          )
          .bind(ref.lang, ref.title, delta, now)
      );
    }
    if (stmts.length > 0) {
      try {
        await db.batch(stmts);
      } catch {
        /* ignore */
      }
    }
    return json({ ok: true });
  }

  if (body.op === "daily") {
    const lang = typeof body.lang === "string" ? body.lang : "";
    const day = typeof body.day === "string" ? body.day : "";
    const total = body.total;
    const score = body.score;
    if (
      !LANGS.has(lang) ||
      !isPulseDay(day, Date.now()) ||
      typeof total !== "number" ||
      typeof score !== "number" ||
      !Number.isInteger(total) ||
      !Number.isInteger(score) ||
      total < 1 ||
      total > 10 ||
      score < 0 ||
      score > total
    ) {
      return json({ error: "bad daily payload" }, 400);
    }
    try {
      await db
        .prepare(
          "INSERT INTO daily_scores (lang, day, score, count) VALUES (?, ?, ?, 1) ON CONFLICT(lang, day, score) DO UPDATE SET count = count + 1"
        )
        .bind(lang, day, score)
        .run();
      const { results } = await db
        .prepare("SELECT score, count FROM daily_scores WHERE lang = ? AND day = ?")
        .bind(lang, day)
        .all<{ score: number; count: number }>();
      let players = 0;
      let atOrBelow = 0;
      for (const row of results) {
        players += row.count;
        if (row.score <= score) atOrBelow += row.count;
      }
      const percentile = players > 0 ? Math.min(99, Math.max(1, Math.round((atOrBelow / players) * 100))) : 50;
      return json({ configured: true, percentile, players });
    } catch {
      return json({ configured: true }, 200);
    }
  }

  return json({ error: "unknown op" }, 400);
}

function withHtmlHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    // The workers.dev hostname would be a second, duplicate copy of the site: send people to the real one.
    if (url.hostname.endsWith(".workers.dev")) {
      return Response.redirect(`${SITE_URL}${url.pathname}${url.search}`, 302);
    }

    if (url.pathname === "/api/pulse") {
      return handlePulse(req, url, env, ctx);
    }
    if (url.pathname === "/api/featured") {
      return handleFeatured(url, ctx);
    }
    if (url.pathname === "/api/related") {
      return handleRelated(url, ctx);
    }
    if (url.pathname === "/api/topic") {
      return handleTopic(url, ctx);
    }
    if (url.pathname === "/api/card") {
      return handleCard(url, ctx, req.method, env.SHARE_CARDS === "1");
    }
    if (url.pathname === "/api/og") {
      return handleOg(url, ctx, req.method, env.SHARE_CARDS === "1");
    }

    // Serve edge-cached dynamic OG cards to social link crawlers on page routes.
    const ua = req.headers.get("user-agent") ?? "";
    if ((req.method === "GET" || req.method === "HEAD") && CRAWLER_UA.test(ua)) {
      return handleOg(url, ctx, req.method, env.SHARE_CARDS === "1");
    }

    const res = await env.ASSETS.fetch(req);
    const out = withHtmlHeaders(res);
    // `/?read=…` and `/?a=…` serve the home shell: tell search engines the home page is the canonical URL.
    if (url.pathname === "/" && url.search) out.headers.set("Link", `<${SITE_URL}/>; rel="canonical"`);
    return out;
  },
};
