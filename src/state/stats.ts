import { useSyncExternalStore } from "react";
import { storage } from "../lib/storage";

/** What you did on a day. r = read/lingered, s = saved, q = quiz answered, c = quiz correct. */
export interface Day {
  r: number;
  s: number;
  q: number;
  c: number;
}
export interface Stats {
  days: Record<string, Day>;
  /** Dates on which "Today's five" was finished. */
  daily: Record<string, boolean>;
}

const KEY = "scroll.stats.v1";

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function load(): Stats {
  const s = storage.get<Stats>(KEY, { days: {}, daily: {} });
  return { days: s.days ?? {}, daily: s.daily ?? {} };
}

let state: Stats = load();
const listeners = new Set<() => void>();

function commit(next: Stats) {
  // Keep a quarter of history; plenty for streaks and weekly recaps.
  const keys = Object.keys(next.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete next.days[k];
  state = next;
  storage.set(KEY, state);
  listeners.forEach((l) => l());
}

export function record(kind: keyof Day, n = 1) {
  const k = dayKey();
  const day = state.days[k] ?? { r: 0, s: 0, q: 0, c: 0 };
  commit({ ...state, days: { ...state.days, [k]: { ...day, [kind]: day[kind] + n } } });
}

export function markDaily() {
  const k = dayKey();
  if (state.daily[k]) return;
  commit({ ...state, daily: { ...state.daily, [k]: true } });
}

export function resetStats() {
  commit({ days: {}, daily: {} });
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

const active = (d?: Day) => !!d && d.r + d.s + d.q > 0;

/** Consecutive active days ending today (or yesterday, so the streak isn't lost before you open the app). */
export function streakOf(stats: Stats, now = new Date()): number {
  const d = new Date(now);
  if (!active(stats.days[dayKey(d)])) d.setDate(d.getDate() - 1);
  let n = 0;
  while (active(stats.days[dayKey(d)])) {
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
      total.r += day.r;
      total.s += day.s;
      total.q += day.q;
      total.c += day.c;
    }
    d.setDate(d.getDate() - 1);
  }
  return total;
}

/** Articles read or lingered on today. */
export const todayReads = (stats: Stats, now = new Date()): number => stats.days[dayKey(now)]?.r ?? 0;
