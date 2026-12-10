/**
 * Stateless Vercel Edge function for dynamic OpenGraph link previews.
 * Triggered ONLY for social link crawlers (WhatsApp, iMessage, X, Discord,
 * Slack, Telegram, Reddit, Bluesky) via vercel.json `has` header rewrite,
 * so human users get zero added latency while shared articles, Pages,
 * Rabbit-Hole Trails, Collections, and Today's Five unfurl with rich cards.
 */
export const config = { runtime: "edge" };

const LANGS = new Set(["en", "es", "fr", "de", "pt", "it", "ja"]);
const NON_ARTICLE_NS =
  /^(Main_Page|Special|Spécial|Especial|Spezial|特別|Wikipedia|Wikipédia|ウィキペディア|Portal|File|Image|Help|Category|Template|Talk|User|Draft|Module):/i;

const SITE_URL = "https://scroll.alexspark.es";
const DEFAULT_IMG = `${SITE_URL}/scroll-og.png`;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

async function fetchWikiSummary(lang: string, title: string): Promise<{
  title: string;
  description: string;
  image: string;
} | null> {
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
    return {
      title: data.title || title,
      description: desc,
      image: img,
    };
  } catch {
    return null;
  }
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.searchParams.get("path") || "/";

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

  const canonical = `${SITE_URL}${path}${url.search.replace(/([?&])path=[^&]*(&?)/, (_, p1, p2) => (p2 ? p1 : ""))}`;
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
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}
