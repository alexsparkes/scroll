import type { Article } from "./wiki";
import { makeQuiz, type Quiz } from "./quiz";

/** Everything that can be one full-screen plate. */
export type Entry =
  | { kind: "article"; key: string; article: Article }
  | { kind: "quiz"; key: string; quiz: Quiz }
  | { kind: "hero"; key: string; article: Article }
  | { kind: "end"; key: string };

export const QUIZ_EVERY = 8;

/** Articles in order, with a quiz about the last few after every eighth. `extra` plates are slotted in at fixed positions. */
export function withQuizzes(articles: Article[], extras: { at: number; article: Article }[] = []): Entry[] {
  const out: Entry[] = [];
  const used = new Set<string>();
  articles.forEach((article, i) => {
    out.push({ kind: "article", key: article.id, article });
    for (const x of extras) {
      if (x.at === i + 1 && !used.has(x.article.id) && !articles.some((a) => a.id === x.article.id)) {
        used.add(x.article.id);
        out.push({ kind: "article", key: x.article.id, article: x.article });
      }
    }
    if ((i + 1) % QUIZ_EVERY === 0) {
      const pool = articles.slice(Math.max(0, i + 1 - QUIZ_EVERY), i + 1);
      const quiz = makeQuiz(pool, `q${i}:${pool[0].id}`);
      if (quiz) out.push({ kind: "quiz", key: `quiz:${i}:${pool[0].id}`, quiz });
    }
  });
  return out;
}
