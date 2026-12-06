import { useCallback, useEffect, useRef, useState } from "react";
import type { Article } from "./wiki";

/**
 * An endless feed built from repeated calls to `fetchBatch`, de-duplicated.
 * Mount it under a `key` that changes with the subject: it never resets itself.
 */
export function useBatchFeed(fetchBatch: (signal: AbortSignal) => Promise<Article[]>) {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const seen = useRef(new Set<string>());
  const inflight = useRef(false);
  const ctrl = useRef(new AbortController());
  const fetcher = useRef(fetchBatch);
  useEffect(() => {
    fetcher.current = fetchBatch;
  });

  const loadMore = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const batch = await fetcher.current(ctrl.current.signal);
        const fresh = batch.filter((a) => !seen.current.has(a.id));
        fresh.forEach((a) => seen.current.add(a.id));
        if (fresh.length > 0) {
          setArticles((prev) => [...prev, ...fresh]);
          setFailed(false);
          return;
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setFailed(true);
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // A fresh controller per run: StrictMode mounts, cleans up and mounts again.
    const c = new AbortController();
    ctrl.current = c;
    inflight.current = false;
    void loadMore();
    return () => {
      c.abort();
      inflight.current = false;
    };
  }, [loadMore]);

  const retry = useCallback(() => {
    setFailed(false);
    void loadMore();
  }, [loadMore]);

  return { articles, loading, failed, loadMore, retry };
}
