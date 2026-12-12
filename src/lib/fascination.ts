import { articleId, preferredThumbWidth, resizeThumb, type Article, type LangCode } from "./wiki";
import { isTopicId, type TopicId } from "./topics";
import { sampleTopics, shuffle, type Profile } from "./profile";

interface CompactItem {
  t: string;
  d?: string;
  e: string;
  i: [string, number, number];
  m: number;
  k: string;
}

interface IndexPayload {
  v: 1;
  lang: LangCode;
  generatedAt: string;
  items: CompactItem[];
}

const cache = new Map<LangCode, Promise<Article[]>>();

/**
 * Loads the pre-curated static Fascination Index (`/index/<lang>.json`) once per
 * session. Gives sub-200ms cold starts with 100% visually compelling Featured/Good
 * Wikipedia articles and pre-attached TopicIds so implicit dwell/skip works immediately.
 */
export function loadFascinationIndex(lang: LangCode): Promise<Article[]> {
  let hit = cache.get(lang);
  if (!hit) {
    hit = fetch(`/index/${lang}.json`)
      .then((res) => (res.ok ? (res.json() as Promise<IndexPayload>) : null))
      .then((data) => {
        if (!data || data.v !== 1 || !Array.isArray(data.items)) return [];
        const thumbW = preferredThumbWidth();
        return data.items
          .filter((x) => x && typeof x.t === "string" && typeof x.e === "string" && Array.isArray(x.i))
          .map((x): Article => {
            const topic = isTopicId(x.k) ? (x.k as TopicId) : undefined;
            return {
              id: articleId(lang, x.t),
              lang,
              title: x.t,
              description: x.d,
              extract: x.e,
              image: {
                src: resizeThumb(x.i[0], thumbW, x.i[1]),
                fallbackSrc: x.i[0],
                width: x.i[1],
                height: x.i[2],
              },
              minutes: x.m || 0,
              topic,
              source: topic ? { kind: "topic", topic } : { kind: "random" },
            };
          });
      })
      .catch(() => [])
      .then((list) => {
        // Never remember a failure: an early (Welcome-time) warm-up on a flaky network must not
        // leave the feed with an empty index for the rest of the session.
        if (list.length === 0 && cache.get(lang) === hit) cache.delete(lang);
        return list;
      });
    cache.set(lang, hit);
  }
  return hit;
}

function saveDataEnabled(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !!nav.connection?.saveData;
}

/** Gems whose photographs are already on their way, so the first plate is not a flat tone. */
const warm = new Map<LangCode, Article[]>();
const warmedSrc = new Set<string>();

/**
 * Called while the visitor is still choosing interests: loads the index (free when cached) and
 * preloads the photographs of `count` gems that fit `topics`, which `pickCuratedGems` then serves first.
 * Same CORS mode as the plate's own <img>, so the browser and service-worker caches are shared.
 */
export async function warmFirstGems(lang: LangCode, topics: readonly TopicId[] = [], count = 2): Promise<void> {
  if (saveDataEnabled()) return;
  const all = await loadFascinationIndex(lang);
  const fits = (a: Article) => !!a.image && (topics.length === 0 || (!!a.topic && isTopicId(a.topic) && topics.includes(a.topic)));
  const kept = (warm.get(lang) ?? []).filter(fits).slice(0, count);
  const keptIds = new Set(kept.map((a) => a.id));
  const fill = shuffle(all.filter((a) => fits(a) && !keptIds.has(a.id))).slice(0, count - kept.length);
  const chosen = [...kept, ...fill];
  warm.set(lang, chosen);
  for (const a of chosen) {
    const src = a.image?.src;
    if (!src || warmedSrc.has(src)) continue;
    if (warmedSrc.size > 40) warmedSrc.clear();
    warmedSrc.add(src);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.src = src;
  }
}

/** Pick `count` curated gems matching the user's taste weights (respecting muted 0-weight topics). */
export async function pickCuratedGems(
  lang: LangCode,
  profile: Profile,
  seen: Set<string>,
  count = 6
): Promise<Article[]> {
  const all = await loadFascinationIndex(lang);
  if (all.length === 0) return [];
  const available = all.filter((a) => !seen.has(a.id));
  if (available.length === 0) return [];

  // Serve the pre-warmed gems first (they drop out once `seen` has them), while they still fit the taste in force.
  const hot = (warm.get(lang) ?? []).filter(
    (a) =>
      !seen.has(a.id) &&
      (!profile.decided ||
        profile.mode === "random" ||
        !a.topic ||
        !isTopicId(a.topic) ||
        profile.weights[a.topic] > 0)
  );
  const withHot = (list: Article[]) => {
    if (hot.length === 0) return list;
    const ids = new Set(hot.map((a) => a.id));
    return [...hot, ...list.filter((a) => !ids.has(a.id))].slice(0, count);
  };

  if (!profile.decided || profile.mode === "random") {
    return withHot(shuffle(available).slice(0, count));
  }

  const byTopic = new Map<TopicId, Article[]>();
  for (const a of available) {
    if (!a.topic || !isTopicId(a.topic)) continue;
    if (profile.weights[a.topic] <= 0) continue;
    const list = byTopic.get(a.topic) ?? [];
    list.push(a);
    byTopic.set(a.topic, list);
  }

  const out: Article[] = [];
  const pickedIds = new Set<string>();
  const sampled = sampleTopics(profile.weights, count * 2);
  for (const topic of sampled) {
    if (out.length >= count) break;
    const pool = byTopic.get(topic);
    if (!pool || pool.length === 0) continue;
    const idx = Math.floor(Math.random() * pool.length);
    const chosen = pool.splice(idx, 1)[0];
    if (chosen && !pickedIds.has(chosen.id)) {
      pickedIds.add(chosen.id);
      out.push(chosen);
    }
  }

  if (out.length < count) {
    const rest = shuffle(
      available.filter(
        (a) => !pickedIds.has(a.id) && (!a.topic || !isTopicId(a.topic) || profile.weights[a.topic] > 0)
      )
    );
    for (const a of rest) {
      if (out.length >= count) break;
      out.push(a);
    }
  }

  return withHot(shuffle(out));
}
