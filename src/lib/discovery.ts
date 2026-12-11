import {
  action,
  feedProps,
  feedWorthy,
  fetchRandomBatch,
  fetchRelated,
  type Article,
  type LangCode,
  type RawPage,
} from "./wiki";
import { topicFromLabel, topicSearch, type TopicId } from "./topics";
import { sampleTopics, shuffle, type Mode, type Profile } from "./profile";
import { getSettings } from "../state/settings";

type Pages = { query?: { pages?: RawPage[] } };

/** Cache outgoing link lists per `lang:seed` so PageView/feed pagination never re-fetches 500 links. */
const linkCache = new Map<string, string[]>();
const LINK_CACHE_MAX = 40;

/**
 * Random articles of one interest, via Wikipedia's own topic classifier.
 *
 * Wikipedia's random topic search is slow, so the edge (`/api/topic`) builds a cached pool of ~40
 * articles per interest. We shuffle that pool and hand it out in slices, so a topic page paints from one
 * fast request and the next batches cost nothing. Only when the pool runs dry (or the edge is
 * unavailable, e.g. `vite dev`) do we fall back to asking Wikipedia directly.
 */
const topicPool = new Map<string, Article[]>();
const topicServed = new Map<string, Set<string>>();
const topicFilling = new Map<string, Promise<void>>();

function fillTopicPool(lang: LangCode, topic: TopicId): Promise<void> {
  const key = `${lang}:${topic}`;
  const running = topicFilling.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const res = await fetch(`/api/topic?lang=${lang}&t=${topic}`);
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return;
      const data = (await res.json()) as { pages?: RawPage[] };
      const served = topicServed.get(key) ?? new Set<string>();
      topicServed.set(key, served);
      const inPool = new Set((topicPool.get(key) ?? []).map((a) => a.id));
      const fresh = feedWorthy(data.pages ?? [], lang)
        .filter((a) => !served.has(a.id) && !inPool.has(a.id))
        .map((a): Article => ({ ...a, topic, source: { kind: "topic", topic } }));
      topicPool.set(key, [...(topicPool.get(key) ?? []), ...shuffle(fresh)]);
    } catch {
      /* the direct query below takes over */
    } finally {
      topicFilling.delete(key);
    }
  })();
  topicFilling.set(key, job);
  return job;
}

/** Warm a topic before the user opens it (hover or focus on its tile). */
export function prefetchTopic(lang: LangCode, topic: TopicId): void {
  if ((topicPool.get(`${lang}:${topic}`)?.length ?? 0) >= 12) return;
  void fillTopicPool(lang, topic);
}

export async function fetchTopicBatch(
  lang: LangCode,
  topic: TopicId,
  limit: number,
  signal?: AbortSignal
): Promise<Article[]> {
  const key = `${lang}:${topic}`;
  if ((topicPool.get(key)?.length ?? 0) < limit) await fillTopicPool(lang, topic);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const pool = topicPool.get(key);
  if (pool && pool.length > 0) {
    const out = pool.splice(0, limit);
    const served = topicServed.get(key) ?? new Set<string>();
    out.forEach((a) => served.add(a.id));
    topicServed.set(key, served);
    return out;
  }

  const data = await action<Pages>(
    lang,
    {
      generator: "search",
      gsrsearch: `articletopic:${topicSearch(topic)}`,
      gsrnamespace: 0,
      gsrsort: "random",
      gsrlimit: Math.min(20, Math.max(8, limit * 2 + 2)),
      ...feedProps(),
    },
    signal
  );
  return feedWorthy(data.query?.pages ?? [], lang)
    .slice(0, limit)
    .map((a) => ({ ...a, topic, source: { kind: "topic", topic } }));
}

/**
 * Articles semantically related to `seed`: uses Wikipedia's fast 1-request
 * `rest_v1/page/related` first, then falls back to cached outgoing links when
 * digging deeper on a PageView.
 */
export async function fetchLinkedBatch(
  lang: LangCode,
  seed: string,
  limit: number,
  signal?: AbortSignal,
  options?: { seen?: Set<string>; deepFallback?: boolean }
): Promise<Article[]> {
  const seen = options?.seen;
  try {
    const related = await fetchRelated(lang, seed, signal);
    const fresh = seen ? related.filter((a) => !seen.has(a.id)) : related;
    if (fresh.length >= Math.min(limit, 4) || !options?.deepFallback) {
      return fresh
        .slice(0, limit)
        .map((a) => ({ ...a, source: { kind: "link", from: seed } }));
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
  }

  // Fallback for deeper pagination beyond the ~20 REST related articles.
  const key = `${lang}:${seed}`;
  let titles = linkCache.get(key);
  if (!titles) {
    const links = await action<{ query?: { pages?: { links?: { title: string }[] }[] } }>(
      lang,
      { prop: "links", titles: seed, redirects: 1, pllimit: "max", plnamespace: 0 },
      signal
    );
    titles = (links.query?.pages?.[0]?.links ?? []).map((l) => l.title);
    linkCache.set(key, titles);
    if (linkCache.size > LINK_CACHE_MAX) linkCache.delete(linkCache.keys().next().value!);
  }
  if (titles.length === 0) return [];
  const remaining = seen ? titles.filter((t) => !seen.has(`${lang}:${t}`)) : titles;
  if (remaining.length === 0) return [];
  const picked = shuffle(remaining).slice(0, Math.min(20, limit * 2 + 4));
  const data = await action<Pages>(
    lang,
    { titles: picked.join("|"), redirects: 1, ...feedProps() },
    signal
  );
  return feedWorthy(data.query?.pages ?? [], lang)
    .slice(0, limit)
    .map((a) => ({ ...a, source: { kind: "link", from: seed } }));
}

const PLANS: Record<Mode, { topic: number; link: number; random: number }> = {
  random: { topic: 0, link: 0, random: 1 },
  balanced: { topic: 0.55, link: 0.2, random: 0.25 },
  focused: { topic: 0.7, link: 0.2, random: 0.1 },
};

const BATCH = 18;
const MAX_TOPICS_PER_BATCH = 3;

/**
 * One feed batch, mixed from three sources: topics you like (capped to 3 API
 * requests per batch), semantic related pages from what you saved/followed,
 * and pure random (always, so you never end up in a bubble).
 */
export async function fetchMixedBatch(
  lang: LangCode,
  profile: Profile,
  signal?: AbortSignal
): Promise<Article[]> {
  if (!profile.decided || profile.mode === "random") {
    return fetchRandomBatch(lang, signal);
  }

  const plan = PLANS[profile.mode] ?? PLANS.balanced;
  // Followed pages first: they are the strongest signal of what you want more of.
  const seeds = [...profile.following, ...profile.interests].filter((i) => i.lang === lang).slice(0, 10);
  const linkShare = seeds.length ? plan.link : 0;
  const nLink = Math.round(BATCH * linkShare);
  const nTopic = Math.round(BATCH * (plan.topic + (plan.link - linkShare)));
  const nRandom = Math.max(3, BATCH - nLink - nTopic);

  const jobs: Promise<Article[]>[] = [];

  // Sample up to 3 distinct topics weighted by taste to keep per-batch requests to 4-5 total.
  const sampled = sampleTopics(profile.weights, nTopic);
  const counts = new Map<TopicId, number>();
  for (const t of sampled) counts.set(t, (counts.get(t) ?? 0) + 1);
  const topTopics = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TOPICS_PER_BATCH);

  if (topTopics.length > 0) {
    const totalPicked = topTopics.reduce((acc, [, n]) => acc + n, 0);
    for (const [topic, count] of topTopics) {
      const share = Math.max(2, Math.round((count / totalPicked) * nTopic));
      jobs.push(fetchTopicBatch(lang, topic, share, signal));
    }
  }

  if (nLink > 0) {
    const chosen = shuffle(seeds.slice(0, 6)).slice(0, 1);
    for (const seed of chosen) {
      jobs.push(fetchLinkedBatch(lang, seed.title, nLink, signal));
    }
  }

  jobs.push(
    fetchRandomBatch(lang, signal, nRandom + 6).then((list) =>
      list.slice(0, nRandom).map((a) => ({ ...a, source: { kind: "random" as const } }))
    )
  );

  const settled = await Promise.allSettled(jobs);
  const articles = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (articles.length === 0) {
    const failure = settled.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (failure) throw failure.reason;
  }
  const seen = new Set<string>();
  return shuffle(articles).filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

/** Batches from the topics you care about least (plus a pinch of random), to break the bubble. */
export async function fetchSurpriseBatch(lang: LangCode, profile: Profile, signal?: AbortSignal): Promise<Article[]> {
  const far = (Object.entries(profile.weights) as [TopicId, number][])
    .filter(([, w]) => w > 0) // Respect explicitly muted (0-weight) topics.
    .sort((a, b) => a[1] - b[1])
    .slice(0, 8)
    .map(([id]) => id);
  const chosen = shuffle(far).slice(0, 3);
  const jobs = [
    ...chosen.map((t) => fetchTopicBatch(lang, t, 5, signal)),
    fetchRandomBatch(lang, signal, 8).then((l) => l.slice(0, 4)),
  ];
  const settled = await Promise.allSettled(jobs);
  const list = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (list.length === 0) {
    const fail = settled.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (fail) throw fail.reason;
  }
  const seen = new Set<string>();
  return shuffle(list).filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

/* ───────────────────────────── Helpers for the quiz ───────────────────────────── */

/** Thumbnails for the quiz tiles in one request (images are language-independent). */
export async function fetchTileImages(
  titles: readonly string[],
  signal?: AbortSignal
): Promise<Record<string, string>> {
  if (titles.length === 0) return {};
  const data = await action<{
    query?: {
      normalized?: { from: string; to: string }[];
      redirects?: { from: string; to: string }[];
      pages?: RawPage[];
    };
  }>(
    "en",
    {
      titles: titles.join("|"),
      redirects: 1,
      prop: "pageimages",
      piprop: "thumbnail",
      pithumbsize: 500,
      pilimit: "max",
    },
    signal
  );
  const q = data.query ?? {};
  const byTitle = new Map((q.pages ?? []).map((p) => [p.title, p.thumbnail?.source]));
  const out: Record<string, string> = {};
  for (const requested of titles) {
    const n = q.normalized?.find((x) => x.from === requested)?.to ?? requested;
    const r = q.redirects?.find((x) => x.from === n)?.to ?? n;
    const src = byTitle.get(r);
    if (src) out[requested] = src;
  }
  return out;
}

/** What topics is this article about? Asks Wikimedia's topic model (when enabled). Best effort. */
export async function classifyArticle(
  lang: string,
  title: string,
  signal?: AbortSignal
): Promise<TopicId[]> {
  if (!getSettings().remoteClassify) return [];
  try {
    const res = await fetch(
      "https://api.wikimedia.org/service/lw/inference/v1/models/outlink-topic-model:predict",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page_title: title, lang }),
        signal,
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      prediction?: { results?: { topic: string; score: number }[] };
    };
    const found = new Set<TopicId>();
    for (const r of data.prediction?.results ?? []) {
      if (r.score < 0.5) continue;
      const id = topicFromLabel(r.topic);
      if (id) found.add(id);
    }
    return [...found].slice(0, 3);
  } catch {
    return [];
  }
}
