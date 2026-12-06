import { TOPIC_IDS, isTopicId, type TopicId } from "./topics";

export type Mode = "random" | "balanced" | "focused";

export interface Interest {
  lang: string;
  title: string;
  /** Cached for the "Your pages" list. */
  thumb?: string;
  desc?: string;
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
const MIN_WEIGHT = 0.02;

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

export const clampWeight = (w: number) => Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, w));

/** Weights from the quiz: picks, plus a nudge from each "this or that" answer. */
export function weightsFromQuiz(picks: TopicId[], chosen: TopicId[][]): Record<TopicId, number> {
  const w = flatWeights();
  for (const id of picks) w[id] = PICKED;
  for (const group of chosen) {
    for (const id of group) w[id] = clampWeight(w[id] + (picks.includes(id) ? 0.3 : 0.45));
  }
  return w;
}

/** Taste drifts: unattended weights relax towards the baseline (~2% per day). */
export function decay(profile: Profile, now = Date.now()): Profile {
  const days = Math.max(0, (now - profile.updatedAt) / 864e5);
  if (days < 0.5) return profile;
  const k = Math.pow(0.98, days);
  const weights = { ...profile.weights };
  for (const id of TOPIC_IDS) weights[id] = clampWeight(BASE + (weights[id] - BASE) * k);
  return { ...profile, weights, updatedAt: now };
}

export const SIGNAL_DELTA = { save: 1, read: 0.6, dwell: 0.2, skip: -0.15 } as const;
export type SignalKind = keyof typeof SIGNAL_DELTA;

/** Draw `n` topics, proportional to weight^1.3 (non-picked topics keep a small chance). */
export function sampleTopics(weights: Record<TopicId, number>, n: number, rng = Math.random): TopicId[] {
  const entries = TOPIC_IDS.map((id) => [id, Math.pow(Math.max(weights[id], MIN_WEIGHT), 1.3)] as const);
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
    if (!raw.startsWith("scroll1.")) return null;
    const b64 = raw.slice(8).replace(/-/g, "+").replace(/_/g, "/");
    const body = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { m?: string; w?: number[] };
    if (!Array.isArray(body.w) || body.w.length !== TOPIC_IDS.length) return null;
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
