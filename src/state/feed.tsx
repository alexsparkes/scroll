import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Article } from "../lib/wiki";
import { fetchMixedBatch } from "../lib/discovery";
import { useProfile } from "./profile";
import { useLang } from "../lib/useLang";

interface FeedContextValue {
  items: Article[];
  loading: boolean;
  failed: boolean;
  /** Index the user last settled on; survives tab changes. */
  activeIndex: number;
  setActiveIndex: (i: number) => void;
  start: () => void;
  loadMore: () => void;
  retry: () => void;
  /** Throw the loaded articles away and fetch a fresh batch (taste changed). */
  refresh: () => void;
}

const FeedContext = createContext<FeedContextValue | null>(null);

export function FeedProvider({ children }: { children: ReactNode }) {
  const lang = useLang();
  const { latest, profile } = useProfile();
  const [items, setItems] = useState<Article[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const started = useRef(false);
  const inflight = useRef(false);
  const generation = useRef(0);
  const seen = useRef(new Set<string>());
  const controller = useRef<AbortController | null>(null);
  const langRef = useRef(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const fetchBatch = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    const gen = generation.current;
    const ctrl = new AbortController();
    controller.current = ctrl;
    // A short timeout per attempt so a hung request can't freeze the feed.
    const timeout = window.setTimeout(() => ctrl.abort(), 12000);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const batch = await fetchMixedBatch(langRef.current, latest.current, ctrl.signal);
        if (gen !== generation.current) return;
        const fresh = batch.filter((a) => !seen.current.has(a.id));
        fresh.forEach((a) => seen.current.add(a.id));
        if (fresh.length > 0) {
          setItems((prev) => [...prev, ...fresh]);
          setFailed(false);
          return;
        }
      }
    } catch {
      if (gen === generation.current) setFailed(true);
    } finally {
      window.clearTimeout(timeout);
      if (gen === generation.current) {
        inflight.current = false;
        setLoading(false);
      }
    }
  }, [latest]);

  const start = useCallback(() => {
    if (started.current) return;
    started.current = true;
    void fetchBatch();
  }, [fetchBatch]);

  const loadMore = useCallback(() => {
    if (!started.current || failed) return;
    void fetchBatch();
  }, [fetchBatch, failed]);

  const retry = useCallback(() => {
    setFailed(false);
    void fetchBatch();
  }, [fetchBatch]);

  // A new language, or a new taste setup, means a new feed.
  const resetKey = `${lang}|${profile.decided}|${profile.mode}`;
  const previousKey = useRef(resetKey);
  const refresh = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    inflight.current = false;
    seen.current = new Set();
    setItems([]);
    setActiveIndex(0);
    setFailed(false);
    setLoading(false);
    if (started.current) void fetchBatch();
  }, [fetchBatch]);

  useEffect(() => {
    if (previousKey.current === resetKey) return;
    previousKey.current = resetKey;
    refresh();
  }, [resetKey, refresh]);

  const value = useMemo(
    () => ({ items, loading, failed, activeIndex, setActiveIndex, start, loadMore, retry, refresh }),
    [items, loading, failed, activeIndex, start, loadMore, retry, refresh]
  );

  return <FeedContext.Provider value={value}>{children}</FeedContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFeed() {
  const ctx = useContext(FeedContext);
  if (!ctx) throw new Error("useFeed must be used within FeedProvider");
  return ctx;
}
