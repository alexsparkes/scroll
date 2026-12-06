import {
  FEED_PROPS,
  action,
  feedWorthy,
  fetchRandomBatch,
  type Article,
  type LangCode,
  type RawPage,
} from "./wiki";
import { topicFromLabel, topicSearch, type TopicId } from "./topics";
import { sampleTopics, shuffle, type Mode, type Profile } from "./profile";

type Pages = { query?: { pages?: RawPage[] } };

/** Random articles of one interest, via Wikipedia's own topic classifier. */
export async function fetchTopicBatch(
  lang: LangCode,
  topic: TopicId,
  limit: number,
  signal?: AbortSignal
): Promise<Article[]> {
  const data = await action<Pages>(
    lang,
    {
      generator: "search",
      gsrsearch: `articletopic:${topicSearch(topic)}`,
      gsrnamespace: 0,
      gsrsort: "random",
      gsrlimit: Math.min(20, limit * 2 + 1),
      ...FEED_PROPS,
    },
    signal
  );
  return feedWorthy(data.query?.pages ?? [], lang)
    .slice(0, limit)
    .map((a) => ({ ...a, topic, source: { kind: "topic", topic } }));
}

/** Articles that the seed article links to: the rabbit hole. */
export async function fetchLinkedBatch(
  lang: LangCode,
  seed: string,
  limit: number,
  signal?: AbortSignal
): Promise<Article[]> {
  const links = await action<{ query?: { pages?: { links?: { title: string }[] }[] } }>(
    lang,
    { prop: "links", titles: seed, redirects: 1, pllimit: "max", plnamespace: 0 },
    signal
  );
  const titles = (links.query?.pages?.[0]?.links ?? []).map((l) => l.title);
  if (titles.length === 0) return [];
  const picked = shuffle(titles).slice(0, Math.min(20, limit * 3));
  const data = await action<Pages>(
    lang,
    { titles: picked.join("|"), redirects: 1, ...FEED_PROPS },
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

/**
 * One feed batch, mixed from three sources: topics you like, links from what
 * you saved or read, and pure random (always, so you never end up in a bubble).
 */
export async function fetchMixedBatch(
  lang: LangCode,
  profile: Profile,
  signal?: AbortSignal
): Promise<Article[]> {
  if (!profile.decided || profile.mode === "random") {
    return fetchRandomBatch(lang, signal);
  }

  const plan = PLANS[profile.mode];
  // Followed pages first: they are the strongest signal of what you want more of.
  const seeds = [...profile.following, ...profile.interests].filter((i) => i.lang === lang).slice(0, 10);
  const linkShare = seeds.length ? plan.link : 0;
  const nLink = Math.round(BATCH * linkShare);
  const nTopic = Math.round(BATCH * (plan.topic + (plan.link - linkShare)));
  const nRandom = Math.max(3, BATCH - nLink - nTopic);

  const jobs: Promise<Article[]>[] = [];

  const perTopic = new Map<TopicId, number>();
  for (const t of sampleTopics(profile.weights, nTopic)) perTopic.set(t, (perTopic.get(t) ?? 0) + 1);
  for (const [topic, n] of perTopic) jobs.push(fetchTopicBatch(lang, topic, n, signal));

  if (nLink > 0) {
    // Favour recent interests, but not exclusively.
    const chosen = shuffle(seeds.slice(0, 6)).slice(0, 2);
    for (const seed of chosen) {
      jobs.push(fetchLinkedBatch(lang, seed.title, Math.ceil(nLink / chosen.length), signal));
    }
  }

  jobs.push(
    fetchRandomBatch(lang, signal, nRandom + 4).then((list) =>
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
    .sort((a, b) => a[1] - b[1])
    .slice(0, 8)
    .map(([id]) => id);
  const chosen = shuffle(far).slice(0, 4);
  const jobs = [
    ...chosen.map((t) => fetchTopicBatch(lang, t, 4, signal)),
    fetchRandomBatch(lang, signal, 8).then((l) => l.slice(0, 4)),
  ];
  const settled = await Promise.allSettled(jobs);
  const list = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (list.length === 0) {
    const fail = settled.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (fail) throw fail.reason;
  }
  return shuffle(list);
}

/* ───────────────────────────── Helpers for the quiz ───────────────────────────── */

/** Thumbnails for the quiz tiles in one request (images are language-independent). */
export async function fetchTileImages(
  titles: readonly string[],
  signal?: AbortSignal
): Promise<Record<string, string>> {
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
      pithumbsize: 640,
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

/** What topics is this article about? Asks Wikimedia's topic model. Best effort. */
export async function classifyArticle(
  lang: string,
  title: string,
  signal?: AbortSignal
): Promise<TopicId[]> {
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
