import { useSyncExternalStore } from "react";
import { storage } from "../lib/storage";

/** Articles per day. 0 means no goal. */
export const GOALS = [0, 3, 5, 10] as const;

const KEY = "scroll.goal.v1";
const load = (): number => {
  const n = storage.get<number>(KEY, 0);
  return (GOALS as readonly number[]).includes(n) ? n : 0;
};

let state = load();
const listeners = new Set<() => void>();

export function setGoal(n: number) {
  state = n;
  storage.set(KEY, n);
  listeners.forEach((l) => l());
}

export function useGoal(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state
  );
}
