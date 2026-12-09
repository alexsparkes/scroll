import type { TFunction } from "i18next";
import { cleanHook, type Article } from "./wiki";

export const readerLink = (lang: string, title: string) =>
  `${window.location.origin}/?read=${encodeURIComponent(`${lang}:${title}`)}`;

/** Native share sheet where there is one, clipboard everywhere else. */
export async function shareArticle(
  article: Pick<Article, "lang" | "title" | "description" | "extract">,
  t: TFunction,
  notify: (message: string) => void
) {
  const url = readerLink(article.lang, article.title);
  const hook =
    article.description?.trim() ||
    cleanHook(article.extract ?? "").split(/(?<=[.!?。])\s*/)[0]?.slice(0, 140) ||
    t("share.text");
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title: article.title, text: hook, url });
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

/** Share plain text (e.g. Today's Five Wordle-style result or Rabbit-Hole trail). */
export async function shareText(
  title: string,
  text: string,
  url: string | undefined,
  copiedMsg: string,
  failedMsg: string,
  notify: (message: string) => void
) {
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title, text, ...(url ? { url } : null) });
      return;
    }
    const payload = url && !text.includes(url) ? `${text}\n${url}` : text;
    await navigator.clipboard.writeText(payload);
    notify(copiedMsg);
  } catch (e) {
    if ((e as DOMException)?.name === "AbortError") return;
    try {
      const payload = url && !text.includes(url) ? `${text}\n${url}` : text;
      await navigator.clipboard.writeText(payload);
      notify(copiedMsg);
    } catch {
      notify(failedMsg);
    }
  }
}
