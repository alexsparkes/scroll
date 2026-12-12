import { useCallback, useEffect, useMemo, useRef } from "react";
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
function parseTarget(raw: string | null): ReaderTarget | null {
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
let landed = false;

/**
 * Keeps the address bar on the article you are looking at (`?a=en:Title`), like a short-video
 * app, so copying the URL always shares what is on screen. It replaces the entry rather than
 * pushing, so Back still leaves the feed in one step. A link that arrives with `?a=` opens
 * that article in the reader, so what is shared is what the other person sees.
 */
export function useFeedUrl(article: { lang: string; title: string } | undefined, readerOpen: boolean) {
  const [, setParams] = useSearchParams();
  const suppress = useRef(false);

  useEffect(() => {
    if (landed) return;
    landed = true;
    const sp = new URLSearchParams(window.location.search);
    const ref = sp.get(FEED_PARAM);
    if (!ref || sp.get(PARAM) || !parseTarget(ref)) return;
    suppress.current = true;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(FEED_PARAM);
        next.set(PARAM, ref);
        return next;
      },
      { replace: true }
    );
  }, [setParams]);

  const ref = article ? `${article.lang}:${article.title}` : null;
  useEffect(() => {
    if (suppress.current) {
      if (readerOpen) suppress.current = false;
      return;
    }
    if (readerOpen) return;
    const have = new URLSearchParams(window.location.search).get(FEED_PARAM);
    if ((have ?? null) === ref) return;
    if (ref && !parseTarget(ref)) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (ref) next.set(FEED_PARAM, ref);
        else next.delete(FEED_PARAM);
        return next;
      },
      { replace: true }
    );
  }, [ref, readerOpen, setParams]);
}
