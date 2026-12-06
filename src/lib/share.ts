import type { TFunction } from "i18next";
import type { Article } from "./wiki";

export const readerLink = (lang: string, title: string) =>
  `${window.location.origin}/?read=${encodeURIComponent(`${lang}:${title}`)}`;

/** Native share sheet where there is one, clipboard everywhere else. */
export async function shareArticle(
  article: Pick<Article, "lang" | "title">,
  t: TFunction,
  notify: (message: string) => void
) {
  const url = readerLink(article.lang, article.title);
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title: article.title, text: t("share.text"), url });
      return;
    }
    await navigator.clipboard.writeText(url);
    notify(t("share.copied"));
  } catch (e) {
    if ((e as DOMException)?.name === "AbortError") return;
    try {
      await navigator.clipboard.writeText(url);
      notify(t("share.copied"));
    } catch {
      notify(t("share.failed"));
    }
  }
}
