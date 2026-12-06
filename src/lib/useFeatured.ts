import { useCallback, useEffect, useState } from "react";
import { fetchFeatured, type FeedResponse, type LangCode } from "./wiki";
import { useLang } from "./useLang";

interface FeaturedData {
  feed: FeedResponse;
  lang: LangCode;
  usedFallback: boolean;
}

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: FeaturedData };

const TTL = 10 * 60 * 1000;
const cache = new Map<string, { at: number; data: FeaturedData }>();

function fresh(lang: string): FeaturedData | undefined {
  const hit = cache.get(lang);
  return hit && Date.now() - hit.at < TTL ? hit.data : undefined;
}

/** Today's featured content (featured article, most read, on this day, picture). */
export function useFeatured() {
  const lang = useLang();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: FeaturedData } | null>(null);
  const key = `${lang}:${attempt}`;
  const cached = attempt === 0 ? fresh(lang) : undefined;

  useEffect(() => {
    if (cached) return;
    const ctrl = new AbortController();
    fetchFeatured(lang, ctrl.signal)
      .then((data) => {
        cache.set(lang, { at: Date.now(), data });
        setResult({ key, data });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setResult({ key });
      });
    return () => ctrl.abort();
    // `cached` is derived from `lang` and `attempt`, which are already deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, attempt, key]);

  let state: State = { status: "loading" };
  if (result?.key === key) {
    state = result.data ? { status: "ready", data: result.data } : { status: "error" };
  } else if (cached) {
    state = { status: "ready", data: cached };
  }

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
