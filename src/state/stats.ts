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
const MAX_DAYS = 800;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function load(): Stats {
  const raw = storage.get<unknown>(KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { days: {}, daily: {}, dailyScores: {} };
  const s = raw as Partial<Stats>;
  const rawDays = s.days && typeof s.days === "object" && !Array.isArray(s.days) ? s.days : {};
  // Coerce every counter to a finite, non-negative number so odd stored data can't turn into NaN later.
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
  const days: Record<string, Day> = {};
  for (const [k, v] of Object.entries(rawDays)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== "object") continue;
    const d = v as Partial<Day>;
    days[k] = { r: num(d.r), s: num(d.s), q: num(d.q), c: num(d.c) };
  }
  const daily = s.daily && typeof s.daily === "object" && !Array.isArray(s.daily) ? s.daily : {};
  const dailyScores =
    s.dailyScores && typeof s.dailyScores === "object" && !Array.isArray(s.dailyScores) ? s.dailyScores : {};
  return { days, daily, dailyScores };
}

let state: Stats = load();
const listeners = new Set<() => void>();

function commit(next: Stats) {
  // Two years of day records (a few dozen bytes each). The streak is computed from these, so a cap any
  // lower than the streak you can reach would silently stop it growing.
  const keys = Object.keys(next.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete next.days[k];
  // "Finished Today's Five" flags are tiny, but they grew forever; keep the same window as the days.
  const dailyKeys = Object.keys(next.daily).sort();
  for (const k of dailyKeys.slice(0, Math.max(0, dailyKeys.length - MAX_DAYS))) delete next.daily[k];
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

/**
 * Days in a row you showed up, ending today (or yesterday, so the streak isn't lost before you open the app).
 *
 * One quiet day doesn't end it: a single missed day between two active days is forgiven, at most once
 * per 7 active days. The forgiven day isn't counted, so the number stays honest.
 */
export function streakOf(stats: Stats, now = new Date()): number {
  const d = new Date(now);
  if (!activeOn(stats, dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  let activeSinceRest = 7; // allow a rest day straight away; it is then earned back every 7 active days
  for (let guard = 0; guard < 4000; guard++) {
    if (activeOn(stats, dayKey(d))) {
      n++;
      activeSinceRest++;
      d.setDate(d.getDate() - 1);
      continue;
    }
    if (activeSinceRest < 7) break;
    const before = new Date(d);
    before.setDate(before.getDate() - 1);
    if (!activeOn(stats, dayKey(before))) break;
    activeSinceRest = 0;
    d.setDate(d.getDate() - 1); // step over the rest day onto the active day before it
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
