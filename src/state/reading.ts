import { useSyncExternalStore } from "react";
import { storage } from "../lib/storage";

export const FONTS = ["default", "sans", "atkinson", "lexend", "dyslexic"] as const;
export const SIZES = ["s", "m", "l", "xl"] as const;
export const SPACINGS = ["normal", "relaxed", "wide"] as const;

export type FontId = (typeof FONTS)[number];
export type SizeId = (typeof SIZES)[number];
export type SpacingId = (typeof SPACINGS)[number];

export interface Reading {
  font: FontId;
  size: SizeId;
  spacing: SpacingId;
}

const KEY = "scroll.reading.v1";
const DEFAULT: Reading = { font: "default", size: "m", spacing: "normal" };

function load(): Reading {
  const raw = storage.get<unknown>(KEY, null);
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Partial<Reading>) : {};
  return {
    font: FONTS.includes(s.font as FontId) ? (s.font as FontId) : DEFAULT.font,
    size: SIZES.includes(s.size as SizeId) ? (s.size as SizeId) : DEFAULT.size,
    spacing: SPACINGS.includes(s.spacing as SpacingId) ? (s.spacing as SpacingId) : DEFAULT.spacing,
  };
}

/** The dyslexia-friendly faces are only downloaded once someone picks them. */
const loaders: Partial<Record<FontId, () => Promise<unknown>>> = {
  atkinson: () =>
    Promise.all([
      import("@fontsource/atkinson-hyperlegible/latin-400.css"),
      import("@fontsource/atkinson-hyperlegible/latin-700.css"),
    ]),
  lexend: () => import("@fontsource-variable/lexend/index.css"),
  dyslexic: () =>
    Promise.all([import("@fontsource/opendyslexic/latin-400.css"), import("@fontsource/opendyslexic/latin-700.css")]),
};

function apply(r: Reading) {
  const el = document.documentElement;
  el.dataset.readFont = r.font;
  el.dataset.readSize = r.size;
  el.dataset.readSpacing = r.spacing;
  void loaders[r.font]?.();
}

let state: Reading = load();
const listeners = new Set<() => void>();
if (typeof document !== "undefined") apply(state);

export function setReading(patch: Partial<Reading>) {
  state = { ...state, ...patch };
  storage.set(KEY, state);
  apply(state);
  listeners.forEach((l) => l());
}

export function resetReading() {
  state = { ...DEFAULT };
  storage.remove(KEY);
  if (typeof document !== "undefined") apply(state);
  listeners.forEach((l) => l());
}

export function useReading(): Reading {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state
  );
}
