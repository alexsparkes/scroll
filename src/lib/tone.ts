import { hash } from "./hash";

/** Deep, desaturated grounds for articles without a photograph. */
const TONES = [
  "oklch(0.31 0.065 150)", // moss
  "oklch(0.32 0.09 28)", // oxblood
  "oklch(0.3 0.06 240)", // ink blue
  "oklch(0.4 0.075 75)", // ochre
  "oklch(0.29 0.045 195)", // slate teal
  "oklch(0.35 0.06 55)", // umber
];

export function initialOf(title: string) {
  const first = Array.from(title.trim())[0] ?? "·";
  return first.toLocaleUpperCase();
}

export const toneFor = (title: string) => TONES[hash(title) % TONES.length];
