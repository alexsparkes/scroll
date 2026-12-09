import {
  action,
  articleId,
  isAllowedArticleTitle,
  isLang,
  preferredThumbWidth,
  type LangCode,
  type RawPage,
} from "./wiki";
import type { SavedArticle } from "../state/saved";

const CHUNK = 20;

/** Turn shared `lang:Title` refs into saved articles in batched requests per language. */
export async function loadSharedList(refs: string[], list: string, signal?: AbortSignal): Promise<SavedArticle[]> {
  const cleanList = list.trim().slice(0, 40) || undefined;
  const byLang = new Map<LangCode, string[]>();
  const order = new Map<string, number>();

  refs.slice(0, 30).forEach((raw, idx) => {
    const sep = raw.indexOf(":");
    if (sep < 1) return;
    const lang = raw.slice(0, sep);
    const title = raw.slice(sep + 1).trim();
    if (!isLang(lang) || !isAllowedArticleTitle(title)) return;
    const listForLang = byLang.get(lang) ?? [];
    if (!listForLang.includes(title)) {
      listForLang.push(title);
      byLang.set(lang, listForLang);
      order.set(`${lang}:${title.toLowerCase()}`, idx);
    }
  });

  const jobs: Promise<SavedArticle[]>[] = [];
  const now = Date.now();
  const thumbW = preferredThumbWidth();

  for (const [lang, titles] of byLang) {
    for (let i = 0; i < titles.length; i += CHUNK) {
      const slice = titles.slice(i, i + CHUNK);
      jobs.push(
        action<{ query?: { pages?: RawPage[] } }>(
          lang,
          {
            titles: slice.join("|"),
            redirects: 1,
            prop: "extracts|pageimages|description",
            exintro: 1,
            explaintext: 1,
            exsentences: 3,
            exlimit: "max",
            piprop: "thumbnail",
            pithumbsize: thumbW,
            pilimit: "max",
          },
          signal
        ).then((data) =>
          (data.query?.pages ?? [])
            .filter((p) => !p.missing && isAllowedArticleTitle(p.title))
            .map((p, j): SavedArticle => {
              const rank = order.get(`${lang}:${p.title.toLowerCase()}`) ?? i + j;
              return {
                id: articleId(lang, p.title),
                lang,
                title: p.title,
                extract: (p.extract ?? "").trim().slice(0, 600),
                description: p.description,
                image: p.thumbnail
                  ? { src: p.thumbnail.source, width: p.thumbnail.width, height: p.thumbnail.height }
                  : undefined,
                savedAt: now - rank,
                read: false,
                list: cleanList,
              };
            })
        )
      );
    }
  }

  const settled = await Promise.allSettled(jobs);
  return settled
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .sort((a, b) => b.savedAt - a.savedAt);
}
