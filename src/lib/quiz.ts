import { hash } from "./hash";
import type { Article, LangCode } from "./wiki";

/** A multiple-choice question made from articles you have just scrolled past. */
export interface Quiz {
  kind: "which" | "blank";
  lang: LangCode;
  /** The article that holds the answer. */
  target: Article;
  /** "which": the description to match. "blank": a sentence with the answer blanked out. */
  prompt: string;
  options: string[];
  correct: number;
}

function rng(seed: string) {
  let a = hash(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], rand: () => number): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const YEAR = /(?<![\d,.])(1[0-9]{3}|20[0-2][0-9])(?![\d])/;
const OFFSETS = [-41, -25, -13, -7, -3, 3, 6, 11, 19, 37];

function blank(target: Article, rand: () => number): Quiz | null {
  const sentences = target.extract.split(/(?<=[.!?。])\s*/).filter((x) => x.length >= 40 && x.length <= 150);
  const sentence = sentences.find((x) => YEAR.test(x));
  if (!sentence) return null;
  const year = Number(sentence.match(YEAR)![1]);
  const wrong = new Set<number>();
  for (const off of shuffled(OFFSETS, rand)) {
    const y = year + off;
    if (y >= 500 && y <= 2026) wrong.add(y);
    if (wrong.size === 3) break;
  }
  if (wrong.size < 3) return null;
  const options = shuffled([year, ...wrong].map(String), rand);
  return {
    kind: "blank",
    lang: target.lang,
    target,
    prompt: sentence.replace(YEAR, "____"),
    options,
    correct: options.indexOf(String(year)),
  };
}

function which(target: Article, pool: Article[], rand: () => number): Quiz | null {
  const desc = target.description?.trim();
  if (!desc || desc.length < 8 || desc.length > 120) return null;
  const others = pool.filter((a) => a.id !== target.id && a.description && a.title !== target.title);
  if (others.length < 3) return null;
  const options = shuffled([target.title, ...shuffled(others, rand).slice(0, 3).map((a) => a.title)], rand);
  return {
    kind: "which",
    lang: target.lang,
    target,
    prompt: desc,
    options,
    correct: options.indexOf(target.title),
  };
}

/** Build a stable question about one of `pool` (the articles you just saw). */
export function makeQuiz(pool: Article[], seed: string): Quiz | null {
  const rand = rng(seed);
  const candidates = shuffled(pool, rand);
  for (const target of candidates) {
    const order = rand() < 0.5 ? [blank, which] : [which, blank];
    for (const make of order) {
      const q = make === blank ? blank(target, rand) : which(target, pool, rand);
      if (q) return q;
    }
  }
  return null;
}
