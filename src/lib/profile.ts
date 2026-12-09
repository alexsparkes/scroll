import { TOPIC_IDS, isTopicId, type TopicId } from "./topics";

export type Mode = "random" | "balanced" | "focused";

export interface Interest {
  lang: string;
  title: string;
  /** Cached for the "Your pages" list. */
  thumb?: string;
  desc?: string;
}

export interface PairChoice {
  winner: TopicId;
  loser: TopicId;
  kind: "rank" | "wildcard";
}

export interface Profile {
  v: 1;
  /** Quiz answered or skipped. */
  decided: boolean;
  mode: Mode;
  picks: TopicId[];
  weights: Record<TopicId, number>;
  /** Count of learned signals (shown on the "Your mix" screen). */
  signals: number;
  /** Recent saves and reads, seeds for link-graph discovery. */
  interests: Interest[];
  /** Pages (articles) the user follows; they seed the link-graph part of the feed. */
  following: Interest[];
  updatedAt: number;
}

export const BASE = 0.1;
export const PICKED = 1;
export const MAX_WEIGHT = 3;
/** 0 means explicitly muted (never sampled for topic batches or Surprise). */
export const MIN_WEIGHT = 0;

export const flatWeights = (): Record<TopicId, number> =>
  Object.fromEntries(TOPIC_IDS.map((id) => [id, BASE])) as Record<TopicId, number>;

export const emptyProfile = (): Profile => ({
  v: 1,
  decided: false,
  mode: "balanced",
  picks: [],
  weights: flatWeights(),
  signals: 0,
  interests: [],
  following: [],
  updatedAt: Date.now(),
});

export const clampWeight = (w: number) =>
  Number.isFinite(w) ? Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, w)) : BASE;

/**
 * Weights from the adaptive quiz: picks start at 1.0, then pairwise winner/loser
 * updates rank your picks against each other and reward genuine wildcard upsets
 * without ever forcing unwanted topics up.
 */
export function weightsFromQuiz(picks: TopicId[], choices: PairChoice[]): Record<TopicId, number> {
  const w = flatWeights();
  for (const id of picks) w[id] = PICKED;
  for (const c of choices) {
    if (c.kind === "rank") {
      w[c.winner] = clampWeight(w[c.winner] + 0.35);
      w[c.loser] = clampWeight(Math.max(0.5, w[c.loser] - 0.1));
    } else {
      // Wildcard pair: pick vs unpicked.
      const upset = !picks.includes(c.winner);
      if (upset) {
        // Genuine discovery: an unpicked wildcard beat one of their own picks!
        w[c.winner] = clampWeight(Math.max(w[c.winner], 0.65));
      } else {
        w[c.winner] = clampWeight(w[c.winner] + 0.15);
        if (!picks.includes(c.loser)) w[c.loser] = clampWeight(Math.min(w[c.loser], 0.04));
      }
    }
  }
  return w;
}

/** Taste drifts: unattended non-muted weights relax towards the baseline (~2% per day). */
export function decay(profile: Profile, now = Date.now()): Profile {
  const updated = Number.isFinite(profile.updatedAt) ? profile.updatedAt : now;
  const days = Math.max(0, (now - updated) / 864e5);
  if (days < 0.5) return profile;
  const k = Math.pow(0.98, days);
  const weights = { ...profile.weights };
  for (const id of TOPIC_IDS) {
    // Respect explicitly muted (0) topics: don't drift them back up automatically.
    if (weights[id] === 0) continue;
    weights[id] = clampWeight(BASE + (weights[id] - BASE) * k);
  }
  return { ...profile, weights, updatedAt: now };
}

export const SIGNAL_DELTA = { save: 1, read: 0.6, dwell: 0.2, skip: -0.15, less: -0.55 } as const;
export type SignalKind = keyof typeof SIGNAL_DELTA;

/** Draw `n` topics, proportional to weight^1.3 (muted 0-weight topics are skipped). */
export function sampleTopics(weights: Record<TopicId, number>, n: number, rng = Math.random): TopicId[] {
  const entries = TOPIC_IDS.map((id) => {
    const raw = weights[id];
    const scaled = raw <= 0 ? 0 : Math.pow(raw, 1.3);
    return [id, scaled] as const;
  }).filter(([, w]) => w > 0);
  if (entries.length === 0) return [];
  const total = entries.reduce((a, [, w]) => a + w, 0);
  const out: TopicId[] = [];
  for (let i = 0; i < n; i++) {
    let r = rng() * total;
    for (const [id, w] of entries) {
      r -= w;
      if (r <= 0) {
        out.push(id);
        break;
      }
    }
  }
  return out;
}

export function shuffle<T>(items: T[], rng = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Shareable text form of a profile: weights only, no browsing history. */
export function encodeProfile(p: Profile): string {
  const body = { m: p.mode, w: TOPIC_IDS.map((id) => Math.round(p.weights[id] * 100) / 100) };
  return "scroll1." + btoa(JSON.stringify(body)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeProfile(code: string): Partial<Profile> | null {
  try {
    const raw = code.trim();
    if (!raw.startsWith("scroll1.") || raw.length > 512) return null;
    const b64 = raw.slice(8).replace(/-/g, "+").replace(/_/g, "/");
    const body = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { m?: string; w?: number[] };
    if (!body || typeof body !== "object" || !Array.isArray(body.w) || body.w.length !== TOPIC_IDS.length) return null;
    const weights = flatWeights();
    TOPIC_IDS.forEach((id, i) => {
      const v = Number(body.w![i]);
      if (!Number.isFinite(v)) throw new Error("bad weight");
      weights[id] = clampWeight(v);
    });
    const mode: Mode = body.m === "random" || body.m === "focused" ? body.m : "balanced";
    return { weights, mode, picks: TOPIC_IDS.filter((id) => weights[id] >= PICKED * 0.9 && isTopicId(id)) };
  } catch {
    return null;
  }
}
