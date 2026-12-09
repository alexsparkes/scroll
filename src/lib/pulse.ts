/**
 * Anonymous Crowd Pulse client (zero accounts, zero cookies, zero PII).
 *
 * Talks to our stateless Vercel `/api/pulse` endpoint when deployed with
 * Upstash Redis configured; degrades completely silently (no errors, no
 * console noise) in local dev or when Redis isn't provisioned yet.
 */
import { action, feedProps, feedWorthy, type Article, type LangCode, type RawPage } from "./wiki";
import { getSettings } from "../state/settings";

export type PulseEventKind = "dwell" | "save" | "read" | "skip" | "less";

export interface DailyPercentile {
  /** Percentage of today's players you matched or beat (0..100). */
  percentile: number;
  /** Total anonymous daily completions recorded today. */
  players: number;
}

const PULSE_URL = "/api/pulse";
let pulseUnavailable = !import.meta.env.PROD;

/** Queue anonymous engagement signals and flush lightly so scrolling stays zero-overhead. */
const queue: { lang: LangCode; title: string; kind: PulseEventKind }[] = [];
let flushTimer: number | null = null;

function flushSignals() {
  flushTimer = null;
  if (pulseUnavailable || queue.length === 0 || !getSettings().remoteClassify) {
    queue.length = 0;
    return;
  }
  const batch = queue.splice(0, 12);
  void fetch(PULSE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op: "events", events: batch }),
    keepalive: true,
  })
    .then((res) => {
      if (res.status === 404 || res.status === 501) pulseUnavailable = true;
    })
    .catch(() => {
      /* optional service */
    });
}

export function sendPulseSignal(lang: LangCode, title: string, kind: PulseEventKind) {
  if (pulseUnavailable || !getSettings().remoteClassify) return;
  queue.push({ lang, title, kind });
  if (queue.length >= 6) {
    if (flushTimer !== null) window.clearTimeout(flushTimer);
    flushSignals();
    return;
  }
  if (flushTimer === null) {
    flushTimer = window.setTimeout(flushSignals, 5000);
  }
}

/** Submit an anonymous Today's Five quiz score and get today's live percentile. */
export async function submitDailyPulse(
  lang: LangCode,
  day: string,
  score: number,
  total: number
): Promise<DailyPercentile | null> {
  if (pulseUnavailable || total <= 0) return null;
  try {
    const res = await fetch(PULSE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "daily", lang, day, score, total }),
    });
    if (res.status === 404 || res.status === 501) {
      pulseUnavailable = true;
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { percentile?: number; players?: number; configured?: boolean };
    if (data.configured === false) {
      pulseUnavailable = true;
      return null;
    }
    if (typeof data.percentile === "number" && typeof data.players === "number" && data.players >= 5) {
      return { percentile: Math.round(data.percentile), players: data.players };
    }
    return null;
  } catch {
    return null;
  }
}

/** Fetch today's crowd-favorite Wikipedia articles for this language, hydrated via Wikimedia. */
export async function fetchCrowdFavorites(
  lang: LangCode,
  limit = 6,
  signal?: AbortSignal
): Promise<Article[]> {
  if (pulseUnavailable) return [];
  try {
    const res = await fetch(`${PULSE_URL}?op=top&lang=${encodeURIComponent(lang)}&limit=${limit * 2}`, {
      signal,
    });
    if (res.status === 404 || res.status === 501) {
      pulseUnavailable = true;
      return [];
    }
    if (!res.ok) return [];
    const data = (await res.json()) as { titles?: string[]; configured?: boolean };
    if (data.configured === false) {
      pulseUnavailable = true;
      return [];
    }
    const titles = (data.titles ?? []).slice(0, 20);
    if (titles.length === 0) return [];
    const hydrated = await action<{ query?: { pages?: RawPage[] } }>(
      lang,
      { titles: titles.join("|"), redirects: 1, ...feedProps() },
      signal
    );
    return feedWorthy(hydrated.query?.pages ?? [], lang).slice(0, limit);
  } catch {
    return [];
  }
}
