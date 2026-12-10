/**
 * Scroll Cloudflare Worker (Static Assets + Security Headers + Dynamic OG + D1 Crowd Pulse).
 */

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

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://cloud.umami.is; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.wikimedia.org https://*.wikipedia.org https://tile.openstreetmap.org; connect-src 'self' https://en.wikipedia.org https://es.wikipedia.org https://fr.wikipedia.org https://de.wikipedia.org https://pt.wikipedia.org https://it.wikipedia.org https://ja.wikipedia.org https://*.wikimedia.org https://cloud.umami.is https://api-gateway.umami.dev; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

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
      headers: { Accept: "application/json", "User-Agent": "ScrollOG/1.0 (https://scroll.alexspark.es)" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string };
      namespace?: { id?: number };
    };
    if (data.namespace && data.namespace.id !== 0) return null;
    const img =
      data.thumbnail?.source && /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(data.thumbnail.source)
        ? data.thumbnail.source.replace(/\/(\d+)px-/, "/1200px-")
        : DEFAULT_IMG;
    const desc = (data.description || data.extract || "Read on Scroll — Wikipedia, one screen at a time.").slice(0, 200);
    return { title: data.title || title, description: desc, image: img };
  } catch {
    return null;
  }
}

async function handleOg(url: URL): Promise<Response> {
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

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      ...SECURITY_HEADERS,
    },
  });
}

async function handlePulse(req: Request, url: URL, env: Env): Promise<Response> {
  const db = env.PULSE_DB;
  if (!db) return json({ configured: false }, 200);

  if (req.method === "GET") {
    const op = url.searchParams.get("op");
    const lang = url.searchParams.get("lang") ?? "en";
    if (op !== "top" || !LANGS.has(lang)) return json({ error: "bad request" }, 400);
    const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit")) || 6));
    const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 14;
    try {
      const { results } = await db
        .prepare(
          "SELECT title FROM article_scores WHERE lang = ? AND score >= 3 AND updated_at >= ? ORDER BY score DESC LIMIT ?"
        )
        .bind(lang, cutoff, limit)
        .all<{ title: string }>();
      return json(
        { configured: true, titles: results.map((r) => r.title) },
        200,
        "public, max-age=300, s-maxage=300"
      );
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

function withHeaders(res: Response, pathname: string): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  if (pathname === "/sw.js") {
    headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
  } else if (pathname.startsWith("/assets/")) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  } else if (pathname.startsWith("/index/") && pathname.endsWith(".json")) {
    headers.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/api/pulse") {
      return handlePulse(req, url, env);
    }
    if (url.pathname === "/api/og") {
      return handleOg(url);
    }

    // Serve rich dynamic OG cards to social link crawlers on page routes.
    const ua = req.headers.get("user-agent") ?? "";
    const isAsset =
      url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/index/") ||
      /\.(?:js|css|png|svg|ico|webp|jpg|jpeg|woff2?|json|xml|webmanifest)$/i.test(url.pathname);
    if (req.method === "GET" && !isAsset && CRAWLER_UA.test(ua)) {
      return handleOg(url);
    }

    // Never return SPA HTML for missing hashed assets or index files.
    if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/index/")) {
      const assetRes = await env.ASSETS.fetch(req);
      return withHeaders(assetRes, url.pathname);
    }

    const res = await env.ASSETS.fetch(req);
    return withHeaders(res, url.pathname);
  },
};
