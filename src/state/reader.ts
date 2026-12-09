import { useCallback, useMemo } from "react";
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
export function useReader() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const raw = params.get(PARAM);

  const current = useMemo<ReaderTarget | null>(() => {
    if (!raw) return null;
    const i = raw.indexOf(":");
    if (i < 1) return null;
    const lang = raw.slice(0, i);
    const title = raw.slice(i + 1).trim();
    return isLang(lang) && isAllowedArticleTitle(title) ? { lang, title } : null;
  }, [raw]);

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
