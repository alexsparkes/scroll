/**
 * Scroll Cloudflare Worker:
 * - Static SPA pages with security headers & 103 Early Hints preload
 * - Edge-cached Dynamic OG cards for social crawlers (24h Cache API)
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
}

const LANGS = new Set(["en", "es", "fr", "de", "pt", "it", "ja"]);
const NON_ARTICLE_NS =
  /^(Main_Page|Special|Spécial|Especial|Spezial|特別|Wikipedia|Wikipédia|ウィキペディア|Portal|File|Image|Help|Category|Template|Talk|User|Draft|Module):/i;
const CRAWLER_UA =
  /(Twitterbot|facebookexternalhit|Facebot|WhatsApp|Discordbot|Slackbot|LinkedInBot|TelegramBot|Applebot|iMessage|Pinterest|Embedly|Quora Link Preview|Redditbot|Bluesky)/i;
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

async function fetchWikiSummary(lang: string, title: string) {
  try {
    const slug = encodeURIComponent(title.replace(/ /g, "_"));
    const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`, {
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string; width?: number };
      originalimage?: { source?: string; width?: number };
      namespace?: { id?: number };
    };
    if (data.namespace && data.namespace.id !== 0) return null;
    const isWikiHost = (u?: string) => !!u && /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(u);
    let img = DEFAULT_IMG;
    if (isWikiHost(data.originalimage?.source) && (data.originalimage?.width ?? 0) <= 1280) {
      img = data.originalimage!.source!;
    } else if (isWikiHost(data.thumbnail?.source)) {
      const target = (data.originalimage?.width ?? 960) >= 960 ? 960 : 500;
      img = data.thumbnail!.source!.replace(/\/(\d+)px-/, `/${target}px-`);
    }
    const desc = (data.description || data.extract || "Read on Scroll — Wikipedia, one screen at a time.").slice(0, 200);
    return { title: data.title || title, description: desc, image: img };
  } catch {
    return null;
  }
}

async function handleOg(url: URL, ctx: ExecutionContext): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(`https://og.scroll.internal${url.pathname}${url.search}`, { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const path = url.pathname || "/";
  let title = "Scroll — Wikipedia, one screen at a time";
  let description = "Swipe through the world’s knowledge, save what catches your eye, read without leaving.";
  let image = DEFAULT_IMG;

  const readRef = parseRef(url.searchParams.get("read"));
  const pageRef = parseRef(url.searchParams.get("p"));

  if (readRef || (path === "/page" && pageRef)) {
    const ref = (readRef ?? pageRef)!;
    const summary = await fetchWikiSummary(ref.lang, ref.title);
    if (summary) {
      title = `${summary.title} — Scroll`;
      description = summary.description;
      image = summary.image;
    }
  } else if (path === "/trail") {
    const raw = (url.searchParams.get("p") ?? "").slice(0, 2048);
    const stops = raw
      .split("|", 12)
      .map((s) => parseRef(s))
      .filter((x): x is { lang: string; title: string } => x !== null);
    if (stops.length > 0) {
      title = `Rabbit hole: ${stops[0].title} → ${stops[stops.length - 1].title} — Scroll`;
      description = stops.map((s) => s.title).join(" → ").slice(0, 200);
      const firstSummary = await fetchWikiSummary(stops[0].lang, stops[0].title);
      if (firstSummary) image = firstSummary.image;
    }
  } else if (path === "/saved") {
    const name = url.searchParams.get("list")?.trim().slice(0, 40);
    const firstItem = parseRef((url.searchParams.get("items") ?? "").split("|")[0] ?? null);
    if (name) {
      title = `${name} — Scroll Collection`;
      description = "Swipe through a curated Wikipedia collection on Scroll.";
      if (firstItem) {
        const s = await fetchWikiSummary(firstItem.lang, firstItem.title);
        if (s) image = s.image;
      }
    }
  } else if (path === "/daily") {
    title = "Today’s Five — Scroll";
    description = "Five curated Wikipedia articles and a quick daily trivia recap. Play today’s edition.";
  }

  const canonical = `${SITE_URL}${path}${url.search}`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:site_name" content="Scroll" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
</head>
<body>
  <p><a href="${esc(canonical)}">${esc(title)}</a></p>
</body>
</html>`;

  const response = new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      ...SECURITY_HEADERS,
    },
  });
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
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
    if (!hasData(feed)) {
      const yesterday = new Date(today.getTime() - 864e5);
      feed = await fetchWikiFeatured(l, yesterday).catch(() => null);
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

async function handlePulse(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const db = env.PULSE_DB;
  if (!db) return json({ configured: false }, 200);

  if (req.method === "GET") {
    const op = url.searchParams.get("op");
    const lang = url.searchParams.get("lang") ?? "en";
    if (op !== "top" || !LANGS.has(lang)) return json({ error: "bad request" }, 400);
    const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit")) || 6));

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

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  if (body.op === "events" && Array.isArray(body.events)) {
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [];
    for (const raw of body.events.slice(0, 12)) {
      if (!raw || typeof raw !== "object") continue;
      const ev = raw as Record<string, unknown>;
      const lang = typeof ev.lang === "string" ? ev.lang : "";
      const title = typeof ev.title === "string" ? ev.title.trim() : "";
      const delta = typeof ev.kind === "string" ? WEIGHTS[ev.kind] : undefined;
      if (!LANGS.has(lang) || !title || title.length > 200 || delta === undefined) continue;
      stmts.push(
        db
          .prepare(
            "INSERT INTO article_scores (lang, title, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(lang, title) DO UPDATE SET score = score + excluded.score, updated_at = excluded.updated_at"
          )
          .bind(lang, title, delta, now)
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
    const total = Math.round(Number(body.total));
    const score = Math.round(Number(body.score));
    if (!LANGS.has(lang) || !DAY_RE.test(day) || total < 1 || total > 10 || score < 0 || score > total) {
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
    if (url.pathname === "/api/og") {
      return handleOg(url, ctx);
    }

    // Serve edge-cached dynamic OG cards to social link crawlers on page routes.
    const ua = req.headers.get("user-agent") ?? "";
    if (req.method === "GET" && CRAWLER_UA.test(ua)) {
      return handleOg(url, ctx);
    }

    const res = await env.ASSETS.fetch(req);
    return withHtmlHeaders(res);
  },
};
