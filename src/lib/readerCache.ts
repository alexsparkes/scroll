import { articleId, fetchLeadHtml, type Article, type LangCode } from "./wiki";

/**
 * Raw opening-section HTML prefetched for settled plates.
 * Kept separate from Reader.tsx so Reader + DOMPurify stay cleanly code-split
 * and sanitization never runs on the main thread during scrolling.
 */
const leadCache = new Map<string, Promise<string>>();
const MAX = 24;

export function getLeadHtml(lang: LangCode, title: string, signal?: AbortSignal): Promise<string> {
  const id = articleId(lang, title);
  const hit = leadCache.get(id);
  if (hit) return hit;
  const req = fetchLeadHtml(lang, title, signal).catch((err) => {
    if (leadCache.get(id) === req) leadCache.delete(id);
    throw err;
  });
  leadCache.set(id, req);
  if (leadCache.size > MAX) leadCache.delete(leadCache.keys().next().value!);
  return req;
}

export function prefetchLead(lang: LangCode, title: string, signal?: AbortSignal): void {
  const id = articleId(lang, title);
  if (leadCache.has(id)) return;
  void getLeadHtml(lang, title, signal).catch(() => {});
}

export function hasLeadCached(lang: LangCode, title: string): boolean {
  return leadCache.has(articleId(lang, title));
}

/**
 * Articles the user has already seen in a list or on a plate. The Reader paints its
 * title, description and image from these on the very first frame instead of waiting
 * for the summary request, so opening an article does not reflow once data lands.
 */
const seeds = new Map<string, Article>();
const SEED_MAX = 80;

export function seedArticle(article: Article): void {
  const id = articleId(article.lang, article.title);
  seeds.delete(id);
  seeds.set(id, article);
  if (seeds.size > SEED_MAX) seeds.delete(seeds.keys().next().value!);
}

export function getSeed(lang: LangCode, title: string): Article | undefined {
  return seeds.get(articleId(lang, title));
}
