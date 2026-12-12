import { useCallback, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { isAllowedArticleTitle, isLang, type LangCode } from "../lib/wiki";

export interface ReaderTarget {
  lang: LangCode;
  title: string;
}

const PARAM = "read";

/**
 * The reader's open article lives in the URL (?read=en:Title) so the back
 * button closes it, links to it can be shared and the feed underneath is
 * never touched.
 */
export function parseTarget(raw: string | null): ReaderTarget | null {
  if (!raw) return null;
  const i = raw.indexOf(":");
  if (i < 1) return null;
  const lang = raw.slice(0, i);
  const title = raw.slice(i + 1).trim();
  return isLang(lang) && isAllowedArticleTitle(title) ? { lang, title } : null;
}

export function useReader() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const raw = params.get(PARAM);

  const current = useMemo<ReaderTarget | null>(() => parseTarget(raw), [raw]);

  const open = useCallback(
    (target: ReaderTarget, options?: { replace?: boolean }) => {
      if (!isLang(target.lang) || !isAllowedArticleTitle(target.title)) return;
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(PARAM, `${target.lang}:${target.title.trim()}`);
          return next;
        },
        { replace: options?.replace }
      );
    },
    [setParams]
  );

  const close = useCallback(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) {
      navigate(-1);
    } else {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(PARAM);
          return next;
        },
        { replace: true }
      );
    }
  }, [navigate, setParams]);

  return { current, open, close };
}

const FEED_PARAM = "a";

/**
 * Keeps the address bar on the article you are looking at (`?a=en:Title`), like a short-video
 * app, so copying the URL always shares what is on screen. It replaces the entry rather than
 * pushing, so Back still leaves the feed in one step. A link that arrives with `?a=` (or `?read=`)
 * makes the feed itself start on that article (see FeedProvider), so what is shared is what the
 * other person sees, with or without the reader open.
 */
export function useFeedUrl(article: { lang: string; title: string } | undefined, readerOpen: boolean) {
  const [, setParams] = useSearchParams();

  const ref = article ? `${article.lang}:${article.title}` : null;
  useEffect(() => {
    if (readerOpen) return;
    // Nothing to mirror (a quiz plate, or the feed is still loading): leave the address as it is.
    if (!ref || !parseTarget(ref)) return;
    if (new URLSearchParams(window.location.search).get(FEED_PARAM) === ref) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set(FEED_PARAM, ref);
        return next;
      },
      { replace: true }
    );
  }, [ref, readerOpen, setParams]);
}
