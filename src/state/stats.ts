import { useSyncExternalStore } from "react";
import { storage } from "../lib/storage";

/** What you did on a day. r = read/lingered, s = saved, q = quiz answered, c = quiz correct. */
export interface Day {
  r: number;
  s: number;
  q: number;
  c: number;
}

export interface DailyResult {
  right: number;
  total: number;
  /** Compact mask like "110" for Wordle-style shareable tiles. */
  mask: string;
}

export interface Stats {
  days: Record<string, Day>;
  /** Dates on which "Today's five" was finished. */
  daily: Record<string, boolean>;
  /** Scores on each day's Today's Five trivia recap. */
  dailyScores?: Record<string, DailyResult>;
}

const KEY = "scroll.stats.v1";

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function load(): Stats {
  const raw = storage.get<unknown>(KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { days: {}, daily: {}, dailyScores: {} };
  const s = raw as Partial<Stats>;
  const days = s.days && typeof s.days === "object" && !Array.isArray(s.days) ? s.days : {};
  const daily = s.daily && typeof s.daily === "object" && !Array.isArray(s.daily) ? s.daily : {};
  const dailyScores =
    s.dailyScores && typeof s.dailyScores === "object" && !Array.isArray(s.dailyScores) ? s.dailyScores : {};
  return { days, daily, dailyScores };
}

let state: Stats = load();
const listeners = new Set<() => void>();

function commit(next: Stats) {
  // Keep a quarter of history; plenty for streaks and weekly recaps.
  const keys = Object.keys(next.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete next.days[k];
  if (next.dailyScores) {
    const scoreKeys = Object.keys(next.dailyScores).sort();
    for (const k of scoreKeys.slice(0, Math.max(0, scoreKeys.length - 120))) delete next.dailyScores[k];
  }
  state = next;
  storage.set(KEY, state);
  listeners.forEach((l) => l());
}

export function record(kind: keyof Day, n = 1) {
  const k = dayKey();
  const prev = state.days[k];
  const day: Day = {
    r: Number.isFinite(prev?.r) ? prev.r : 0,
    s: Number.isFinite(prev?.s) ? prev.s : 0,
    q: Number.isFinite(prev?.q) ? prev.q : 0,
    c: Number.isFinite(prev?.c) ? prev.c : 0,
  };
  commit({ ...state, days: { ...state.days, [k]: { ...day, [kind]: day[kind] + n } } });
}

export function markDaily(k = dayKey()) {
  if (state.daily[k]) return;
  commit({ ...state, daily: { ...state.daily, [k]: true } });
}

export function recordDailyScore(result: DailyResult, k = dayKey()) {
  const existing = state.dailyScores?.[k];
  if (existing && existing.total === result.total && existing.mask === result.mask) return;
  commit({
    ...state,
    daily: { ...state.daily, [k]: true },
    dailyScores: { ...(state.dailyScores ?? {}), [k]: result },
  });
}

export function resetStats() {
  commit({ days: {}, daily: {}, dailyScores: {} });
}

export function useStats(): Stats {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state
  );
}

const activeOn = (stats: Stats, k: string) => {
  const d = stats.days[k];
  return !!stats.daily[k] || (!!d && d.r + d.s + d.q > 0);
};

/** Consecutive active days ending today (or yesterday, so the streak isn't lost before you open the app). */
export function streakOf(stats: Stats, now = new Date()): number {
  const d = new Date(now);
  if (!activeOn(stats, dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (activeOn(stats, dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function weekOf(stats: Stats, now = new Date()): Day {
  const total: Day = { r: 0, s: 0, q: 0, c: 0 };
  const d = new Date(now);
  for (let i = 0; i < 7; i++) {
    const day = stats.days[dayKey(d)];
    if (day) {
      total.r += day.r || 0;
      total.s += day.s || 0;
      total.q += day.q || 0;
      total.c += day.c || 0;
    }
    d.setDate(d.getDate() - 1);
  }
  return total;
}

/** Articles read or lingered on today. */
export const todayReads = (stats: Stats, now = new Date()): number => stats.days[dayKey(now)]?.r ?? 0;
