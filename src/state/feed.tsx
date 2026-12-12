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
import { fetchSummary, type Article } from "../lib/wiki";
import { parseTarget, type ReaderTarget } from "./reader";
import { fetchMixedBatch } from "../lib/discovery";
import { loadFascinationIndex, pickCuratedGems } from "../lib/fascination";
import { fetchCrowdFavorites } from "../lib/pulse";
import { useProfile } from "./profile";
import { useLang } from "../lib/useLang";
import { useSettings } from "./settings";

interface FeedContextValue {
  items: Article[];
  loading: boolean;
  failed: boolean;
  /** Index the user last settled on; survives tab changes. */
  activeIndex: number;
  setActiveIndex: (i: number) => void;
  /** Quiz answers persisted across tab switches. */
  answers: Record<string, number>;
  recordAnswer: (key: string, choice: number, correct: number) => void;
  /** Current consecutive right-answer streak in quizzes. */
  quizStreak: number;
  start: () => void;
  loadMore: () => void;
  retry: () => void;
  /** Immediately prune upcoming plates matching a dismissed topic (after current plate). */
  pruneTopic: (topic: string, afterArticleId: string) => void;
  /** Throw the loaded articles away and fetch a fresh batch (taste changed). */
  refresh: () => void;
}

const FeedContext = createContext<FeedContextValue | null>(null);

/** The article a shared link (?read= or ?a=) points at, when this page load started on the home feed. */
function sharedTarget(): ReaderTarget | null {
  if (typeof window === "undefined" || window.location.pathname !== "/") return null;
  const sp = new URLSearchParams(window.location.search);
  return parseTarget(sp.get("read")) ?? parseTarget(sp.get("a"));
}

export function FeedProvider({ children }: { children: ReactNode }) {
  const lang = useLang();
  const { latest, profile } = useProfile();
  const { safeFeed } = useSettings();
  const [items, setItems] = useState<Article[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizStreak, setQuizStreak] = useState(0);

  const started = useRef(false);
  const inflight = useRef(false);
  const generation = useRef(0);
  const batchNum = useRef(0);
  /** Curated gems are handed out once per feed, even if the first live batch fails and is retried. */
  const instantServed = useRef(false);
  /** Consumed once: the feed behind a shared link opens on the shared article, not a random one. */
  const shared = useRef<ReaderTarget | null>(sharedTarget());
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
    let timeout = window.setTimeout(() => ctrl.abort(), 12000);
    try {
      const isFirst = batchNum.current === 0;
      // Fast-path cold start: serve curated Fascination Index gems immediately (<200ms)
      // while live Wikipedia + Crowd Pulse hydrate in parallel right behind them.
      if (!instantServed.current) {
        // A shared link: put that article first so the plate behind the reader is the one that was shared.
        const target = shared.current;
        shared.current = null;
        const sharedArticle = target
          ? Promise.race([
              fetchSummary(target.lang, target.title, ctrl.signal).then((s) => s.article, () => null),
              new Promise<null>((r) => window.setTimeout(() => r(null), 2500)),
            ])
          : Promise.resolve(null);
        // Read the profile only after an await: on the very first feed the profile was committed in
        // the same render pass, and `latest` is refreshed by an effect that runs after ours.
        await loadFascinationIndex(langRef.current);
        const first = await sharedArticle;
        if (gen !== generation.current) return;
        instantServed.current = true;
        if (first) {
          seen.current.add(first.id);
          setItems((prev) => [first, ...prev]);
          setFailed(false);
        }
        const instant = await pickCuratedGems(langRef.current, latest.current, seen.current, 6);
        if (gen !== generation.current) return;
        const freshInstant = instant.filter((a) => !seen.current.has(a.id));
        if (freshInstant.length > 0) {
          freshInstant.forEach((a) => seen.current.add(a.id));
          setItems((prev) => [...prev, ...freshInstant]);
          setFailed(false);
        }
      }
      // With plates already on screen a slow live fetch should give up (and offer Retry) sooner.
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => ctrl.abort(), seen.current.size > 0 ? 7000 : 12000);

      for (let attempt = 0; attempt < 3; attempt++) {
        const [mixed, crowd, curated] = await Promise.all([
          fetchMixedBatch(langRef.current, latest.current, ctrl.signal),
          isFirst ? fetchCrowdFavorites(langRef.current, 3, ctrl.signal) : Promise.resolve([]),
          !isFirst ? pickCuratedGems(langRef.current, latest.current, seen.current, 3) : Promise.resolve([]),
        ]);
        if (gen !== generation.current) return;
        const combined = [...crowd, ...curated, ...mixed];
        const fresh = combined.filter((a) => !seen.current.has(a.id));
        fresh.forEach((a) => seen.current.add(a.id));
        if (fresh.length > 0) {
          batchNum.current++;
          setItems((prev) => [...prev, ...fresh]);
          setFailed(false);
          return;
        }
      }
      // Three rounds produced nothing new: surface it instead of spinning silently.
      if (gen === generation.current) setFailed(true);
    } catch {
      // The live batch failed (offline, slow, aborted). With nothing on screen PlateFeed shows the
      // full error; with gems on screen it shows the same message at the end of the runway.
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

  const recordAnswer = useCallback((key: string, choice: number, correct: number) => {
    setAnswers((prev) => {
      if (key in prev) return prev;
      setQuizStreak((s) => (choice === correct ? s + 1 : 0));
      return { ...prev, [key]: choice };
    });
  }, []);

  const pruneTopic = useCallback((topic: string, afterArticleId: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((a) => a.id === afterArticleId);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx + 1), ...prev.slice(idx + 1).filter((a) => a.topic !== topic)];
    });
  }, []);

  // A new language, taste mode, or Safe Feed toggle means a fresh feed.
  const resetKey = `${lang}|${profile.decided}|${profile.mode}|${safeFeed}`;
  const previousKey = useRef(resetKey);
  const refresh = useCallback(() => {
    generation.current++;
    batchNum.current = 0;
    instantServed.current = false;
    controller.current?.abort();
    inflight.current = false;
    seen.current = new Set();
    setItems([]);
    setActiveIndex(0);
    setAnswers({});
    setQuizStreak(0);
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
    () => ({
      items,
      loading,
      failed,
      activeIndex,
      setActiveIndex,
      answers,
      recordAnswer,
      quizStreak,
      start,
      loadMore,
      retry,
      pruneTopic,
      refresh,
    }),
    [items, loading, failed, activeIndex, answers, recordAnswer, quizStreak, start, loadMore, retry, pruneTopic, refresh]
  );

  return <FeedContext.Provider value={value}>{children}</FeedContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFeed() {
  const ctx = useContext(FeedContext);
  if (!ctx) throw new Error("useFeed must be used within FeedProvider");
  return ctx;
}
