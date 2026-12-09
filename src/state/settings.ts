import { useSyncExternalStore } from "react";
import { storage } from "../lib/storage";

export interface AppSettings {
  /** Filter out graphic medical/explicit/self-harm articles and skip them in quizzes. */
  safeFeed: boolean;
  /** Ask Wikimedia's Lift Wing model to classify untagged saved/read articles. */
  remoteClassify: boolean;
}

const KEY = "scroll.settings.v1";
const DEFAULT: AppSettings = { safeFeed: true, remoteClassify: true };

function load(): AppSettings {
  const s = storage.get<unknown>(KEY, null);
  if (!s || typeof s !== "object" || Array.isArray(s)) return { ...DEFAULT };
  const obj = s as Record<string, unknown>;
  return {
    safeFeed: typeof obj.safeFeed === "boolean" ? obj.safeFeed : DEFAULT.safeFeed,
    remoteClassify: typeof obj.remoteClassify === "boolean" ? obj.remoteClassify : DEFAULT.remoteClassify,
  };
}

let state: AppSettings = load();
const listeners = new Set<() => void>();

export function getSettings(): AppSettings {
  return state;
}

export function setSettings(patch: Partial<AppSettings>) {
  state = { ...state, ...patch };
  storage.set(KEY, state);
  listeners.forEach((l) => l());
}

export function resetSettings() {
  state = { ...DEFAULT };
  storage.remove(KEY);
  listeners.forEach((l) => l());
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state
  );
}
