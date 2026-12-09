import { hash } from "./hash";
import { cleanHook, isSensitiveArticle, type Article, type LangCode } from "./wiki";

/** A multiple-choice question made from articles you have just scrolled past. */
export interface Quiz {
  kind: "which" | "blank" | "truefalse" | "first" | "hook";
  lang: LangCode;
  /** The article that holds the answer. */
  target: Article;
  /** "which"/"hook": prompt text. "blank": a sentence with the answer blanked out. */
  prompt: string;
  options: string[];
  correct: number;
  /** truefalse: the true sentence, shown when you get it wrong. */
  reveal?: string;
}

export type Level = "easy" | "normal" | "hard";

/** Quizzes get closer calls when you are acing them, and wider ones when you are not. */
export function levelFromStats(answered: number, correct: number): Level {
  if (answered < 4) return "normal";
  const rate = correct / answered;
  return rate >= 0.8 ? "hard" : rate <= 0.4 ? "easy" : "normal";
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

const YEAR = /(?<![\d,.])(1[0-9]{3}|20[0-9]{2})(?![\d])/;
const OFFSETS: Record<Level, number[]> = {
  easy: [-80, -60, -41, -30, -25, 25, 30, 41, 60, 80],
  normal: [-41, -25, -13, -7, -3, 3, 6, 11, 19, 37],
  hard: [-9, -7, -5, -4, -3, -2, 2, 3, 4, 5, 7, 9],
};

const currentYear = () => new Date().getFullYear();

const sentenceWithYear = (target: Article) =>
  target.extract
    .split(/(?<=[.!?。])\s*/)
    .filter((x) => x.length >= 40 && x.length <= 150)
    .find((x) => YEAR.test(x));

function blank(target: Article, rand: () => number, level: Level): Quiz | null {
  const sentence = sentenceWithYear(target);
  if (!sentence) return null;
  const year = Number(sentence.match(YEAR)![1]);
  const maxYear = currentYear();
  if (year > maxYear) return null;
  const wrong = new Set<number>();
  for (const off of shuffled(OFFSETS[level], rand)) {
    const y = year + off;
    if (y >= 500 && y <= maxYear) wrong.add(y);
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

/** A statement about the article that is either as written or has its year nudged. */
function truefalse(target: Article, rand: () => number, level: Level): Quiz | null {
  const sentence = sentenceWithYear(target);
  if (!sentence) return null;
  const year = Number(sentence.match(YEAR)![1]);
  const maxYear = currentYear();
  if (year > maxYear) return null;
  const lie = rand() < 0.5;
  const off = shuffled(OFFSETS[level], rand).find((o) => year + o >= 500 && year + o <= maxYear);
  if (lie && off === undefined) return null;
  const prompt = lie ? sentence.replace(YEAR, String(year + off!)) : sentence;
  return {
    kind: "truefalse",
    lang: target.lang,
    target,
    prompt,
    options: ["yes", "no"],
    correct: lie ? 1 : 0,
    reveal: lie ? sentence : undefined,
  };
}

const leadYear = (a: Article) => {
  const first = a.extract.split(/(?<=[.!?。])\s*/)[0] ?? "";
  const m = first.match(YEAR);
  const y = m ? Number(m[1]) : null;
  return y && y <= currentYear() ? y : null;
};

/** Which of these started earliest? Only when the first sentence of each gives a year. */
function first(pool: Article[], rand: () => number, level: Level): Quiz | null {
  const gap = level === "hard" ? 8 : level === "easy" ? 60 : 25;
  const dated = shuffled(pool, rand)
    .map((a) => ({ a, y: leadYear(a) }))
    .filter((x): x is { a: Article; y: number } => x.y !== null);
  const picked: { a: Article; y: number }[] = [];
  for (const d of dated) {
    if (picked.every((p) => Math.abs(p.y - d.y) >= gap)) picked.push(d);
    if (picked.length === 3) break;
  }
  if (picked.length < 2) return null;
  const earliest = picked.reduce((m, x) => (x.y < m.y ? x : m));
  const options = picked.map((x) => x.a.title);
  return {
    kind: "first",
    lang: earliest.a.lang,
    target: earliest.a,
    prompt: "",
    options,
    correct: options.indexOf(earliest.a.title),
  };
}

function which(target: Article, pool: Article[], rand: () => number): Quiz | null {
  const desc = target.description?.trim();
  if (!desc || desc.length < 8 || desc.length > 120) return null;
  const others = pool.filter((a) => a.id !== target.id && a.title !== target.title);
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

/** Match a redacted opening fact to its article title (works even when articles lack dates/descriptions). */
function hook(target: Article, pool: Article[], rand: () => number): Quiz | null {
  const sentences = cleanHook(target.extract).split(/(?<=[.!?。])\s*/).filter((s) => s.length >= 45 && s.length <= 160);
  if (sentences.length === 0) return null;
  const raw = sentences[1] ?? sentences[0];
  const escaped = target.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const redacted = raw.replace(new RegExp(escaped, "gi"), "____").trim();
  if (redacted.length < 35) return null;
  const others = pool.filter((a) => a.id !== target.id && a.title !== target.title);
  if (others.length < 3) return null;
  const options = shuffled([target.title, ...shuffled(others, rand).slice(0, 3).map((a) => a.title)], rand);
  return {
    kind: "hook",
    lang: target.lang,
    target,
    prompt: redacted,
    options,
    correct: options.indexOf(target.title),
  };
}

/** Build a stable question about one of `pool` (the articles you just saw), skipping sensitive topics. */
export function makeQuiz(pool: Article[], seed: string, level: Level = "normal"): Quiz | null {
  const safePool = pool.filter((a) => !isSensitiveArticle(a));
  if (safePool.length === 0) return null;
  const rand = rng(seed);
  const kinds = shuffled(["which", "blank", "truefalse", "first", "hook"] as const, rand);
  for (const kind of kinds) {
    if (kind === "first") {
      const q = first(safePool, rand, level);
      if (q) return q;
      continue;
    }
    for (const target of shuffled(safePool, rand)) {
      const q =
        kind === "blank"
          ? blank(target, rand, level)
          : kind === "truefalse"
            ? truefalse(target, rand, level)
            : kind === "which"
              ? which(target, safePool, rand)
              : hook(target, safePool, rand);
      if (q) return q;
    }
  }
  return null;
}

/**
 * Build up to `count` distinct, deterministic trivia questions for Today's Five
 * ("Wordle for Wikipedia"), targeting different articles and varied question kinds.
 */
export function makeDailyQuizzes(articles: Article[], day: string, count = 3): Quiz[] {
  const safePool = articles.filter((a) => !isSensitiveArticle(a));
  if (safePool.length < 2) return [];
  const rand = rng(`daily-quiz:${day}`);
  const out: Quiz[] = [];
  const usedTargets = new Set<string>();
  const usedKinds = new Set<Quiz["kind"]>();
  const ordered = shuffled(safePool, rand);
  const kindOrder = shuffled(["which", "blank", "truefalse", "hook", "first"] as const, rand);

  for (const target of ordered) {
    if (out.length >= count) break;
    for (const kind of kindOrder) {
      if (usedKinds.has(kind) && kindOrder.some((k) => !usedKinds.has(k))) continue;
      const q =
        kind === "first"
          ? first(safePool, rand, "normal")
          : kind === "blank"
            ? blank(target, rand, "normal")
            : kind === "truefalse"
              ? truefalse(target, rand, "normal")
              : kind === "which"
                ? which(target, safePool, rand)
                : hook(target, safePool, rand);
      if (q && !usedTargets.has(q.target.id)) {
        usedTargets.add(q.target.id);
        usedKinds.add(q.kind);
        out.push(q);
        break;
      }
    }
  }

  // Fallback pass if we still need questions (allowing repeated kinds).
  if (out.length < count) {
    for (const target of ordered) {
      if (out.length >= count) break;
      if (usedTargets.has(target.id)) continue;
      const q = which(target, safePool, rand) ?? hook(target, safePool, rand) ?? blank(target, rand, "normal");
      if (q) {
        usedTargets.add(target.id);
        out.push(q);
      }
    }
  }

  return out;
}
