import { fetchSummary, type LangCode } from "./wiki";
import type { SavedArticle } from "../state/saved";

/** Turn shared `lang:Title` refs into saved articles (those that still load). */
export async function loadSharedList(refs: string[], list: string): Promise<SavedArticle[]> {
  const results = await Promise.allSettled(
    refs.map((r) => fetchSummary(r.slice(0, r.indexOf(":")) as LangCode, r.slice(r.indexOf(":") + 1)))
  );
  const now = Date.now();
  const out: SavedArticle[] = [];
  results.forEach((res, i) => {
    if (res.status !== "fulfilled") return;
    const a = res.value.article;
    out.push({
      id: a.id,
      lang: a.lang,
      title: a.title,
      extract: a.extract.slice(0, 600),
      description: a.description,
      image: a.image,
      savedAt: now - i,
      read: false,
      list,
    });
  });
  return out;
}
