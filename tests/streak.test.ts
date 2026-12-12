import { describe, expect, test } from "bun:test";
import { installStorage } from "./stub-storage";

installStorage();
const { streakOf, dayKey } = await import("../src/state/stats");

const now = new Date(2026, 11, 12, 10, 0, 0);
const key = (daysAgo: number) => {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  return dayKey(d);
};
/** Stats where you were active on each of the given days-ago offsets. */
const active = (offsets: number[]) => ({
  days: Object.fromEntries(offsets.map((o) => [key(o), { r: 1, s: 0, q: 0, c: 0 }])),
  daily: {},
  dailyScores: {},
});
const streak = (offsets: number[]) => streakOf(active(offsets), now);

describe("streak", () => {
  test("starts at zero and counts today", () => {
    expect(streak([])).toBe(0);
    expect(streak([0])).toBe(1);
  });

  test("is not lost before you open the app today", () => {
    expect(streak([1])).toBe(1);
    expect(streak([1, 2, 3, 4, 5])).toBe(5);
  });

  test("counts consecutive days", () => {
    expect(streak([0, 1, 2, 3, 4])).toBe(5);
  });

  test("forgives a single missed day, without counting it", () => {
    expect(streak([0, 1, 2, 4, 5, 6])).toBe(6);
    expect(streak([2, 3, 4])).toBe(3); // missed yesterday, read the day before
  });

  test("two missed days in a row end it", () => {
    expect(streak([0, 1, 2, 5, 6, 7])).toBe(3);
    expect(streak([3, 4, 5])).toBe(0);
  });

  test("a rest day is earned back after 7 active days, not before", () => {
    expect(streak([0, 1, 3, 4, 6, 7, 8])).toBe(4); // second gap too soon: it ends here
    expect(streak([0, 1, 2, 3, 4, 5, 6, 7, 9, 10])).toBe(10); // 7+ active days apart: both forgiven
  });

  test("a long streak is not cut off by the history cap", () => {
    const long = Array.from({ length: 400 }, (_, i) => i);
    expect(streak(long)).toBe(400);
  });

  test("finishing Today's Five counts as an active day", () => {
    const stats = { days: {}, daily: { [key(0)]: true }, dailyScores: {} };
    expect(streakOf(stats, now)).toBe(1);
  });
});
