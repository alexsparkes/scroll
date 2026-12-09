import type { Article } from "./wiki";
import { makeQuiz, type Level, type Quiz } from "./quiz";
import type { PictureData } from "./picture";

/** Everything that can be one full-screen plate. */
export type Entry =
  | { kind: "article"; key: string; article: Article }
  | { kind: "quiz"; key: string; quiz: Quiz }
  | { kind: "hero"; key: string; article: Article }
  | { kind: "picture"; key: string; picture: PictureData }
  | { kind: "end"; key: string };

export const QUIZ_EVERY = 8;

/** Articles in order, with a quiz about the last few after every eighth. `extras` are slotted at fixed positions. */
export function withQuizzes(
  articles: Article[],
  extras: { at: number; article: Article }[] = [],
  level: Level = "normal",
  pictures: { at: number; picture: PictureData }[] = []
): Entry[] {
  const out: Entry[] = [];
  const articleIds = new Set(articles.map((a) => a.id));
  const used = new Set<string>();
  articles.forEach((article, i) => {
    out.push({ kind: "article", key: article.id, article });
    for (const x of extras) {
      if (x.at === i + 1 && !used.has(x.article.id) && !articleIds.has(x.article.id)) {
        used.add(x.article.id);
        out.push({ kind: "article", key: x.article.id, article: x.article });
      }
    }
    for (const p of pictures) {
      if (p.at === i + 1) out.push({ kind: "picture", key: `picture:${p.picture.src}`, picture: p.picture });
    }
    if ((i + 1) % QUIZ_EVERY === 0) {
      const pool = articles.slice(Math.max(0, i + 1 - QUIZ_EVERY), i + 1);
      const quiz = makeQuiz(pool, `q${i}:${pool[0].id}`, level);
      if (quiz) out.push({ kind: "quiz", key: `quiz:${i}:${pool[0].id}`, quiz });
    }
  });
  return out;
}
