/** How much of an interest shows up in your feed. Shared by the Mix screen and topic pages. */
export const LEVELS = [
  { key: "off", weight: 0 },
  { key: "less", weight: 0.1 },
  { key: "some", weight: 0.5 },
  { key: "more", weight: 1.2 },
] as const;

export type LevelKey = (typeof LEVELS)[number]["key"];

export const levelOf = (w: number): LevelKey => (w <= 0 ? "off" : w >= 0.8 ? "more" : w >= 0.3 ? "some" : "less");
