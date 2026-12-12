import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ChevronUp, WifiOff } from "lucide-react";
import { useSaved } from "../state/saved";
import { useFeedUrl, useReader } from "../state/reader";
import { useProfile } from "../state/profile";
import { useToast } from "../state/toast";
import { record, todayReads, useStats } from "../state/stats";
import { useGoal } from "../state/goal";
import { Plate } from "./Plate";
import { QuizPlate } from "./QuizPlate";
import { PageHero } from "./PageHero";
import { PicturePlate } from "./PicturePlate";
import { FeedCompanion } from "./FeedCompanion";
import { prefetchLead, seedArticle } from "../lib/readerCache";
import { shareArticle } from "../lib/share";
import { storage } from "../lib/storage";
import { pageLink } from "../lib/links";
import type { Entry } from "../lib/entries";
import type { Article } from "../lib/wiki";

const WINDOW = 3; // plates rendered either side of the active one
const HINT_KEY = "scroll.hint.seen";
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

function saveDataEnabled(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !!nav.connection?.saveData;
}

interface Props {
  entries: Entry[];
  loading: boolean;
  failed: boolean;
  loadMore?: () => void;
  retry: () => void;
  activeIndex: number;
  setActiveIndex: (i: number) => void;
  label: string;
  /** Teach the swipe gesture once (main feed only). */
  hint?: boolean;
  /** Optional external answer store so quiz progress survives tab switches. */
  answers?: Record<string, number>;
  onQuizAnswer?: (key: string, choice: number, correct: number) => void;
  quizStreak?: number;
  /** Optional "Less like this" callback for main feed pruning. */
  onLess?: (article: Article) => void;
  /** Rendered for `end` entries. */
  renderEnd?: () => ReactNode;
  hero?: {
    following: boolean;
    onFollow?: () => void;
    onRead?: boolean;
    onBack: () => void;
    related?: Article[];
    stat?: string;
  };
}

export function PlateFeed({
  entries,
  loading,
  failed,
  loadMore,
  retry,
  activeIndex,
  setActiveIndex,
  label,
  hint,
  answers: externalAnswers,
  onQuizAnswer,
  quizStreak: externalStreak,
  onLess,
  renderEnd,
  hero,
}: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isSaved, toggleSave } = useSaved();
  const { current: readerOpen, open } = useReader();
  const toast = useToast();
  const { signal } = useProfile();
  const goal = useGoal();
  const stats = useStats();
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const [localAnswers, setLocalAnswers] = useState<Record<string, number>>({});
  const [localStreak, setLocalStreak] = useState(0);
  const [listening, setListening] = useState(false);
  const [hintOriginallyUnseen] = useState(() => !storage.getString(HINT_KEY));
  const showHint = !!hint && activeIndex === 0 && hintOriginallyUnseen;
  // Touch screens are taught the swipe; mouse and keyboard users are told the keys instead.
  const [coarsePointer] = useState(() => window.matchMedia("(pointer: coarse)").matches);

  const answers = externalAnswers ?? localAnswers;
  const quizStreak = externalStreak ?? localStreak;

  const active = entries[activeIndex];
  const activeArticle = active && (active.kind === "article" || active.kind === "hero") ? active.article : undefined;
  useFeedUrl(activeArticle, !!readerOpen);

  // Refs for stable callbacks (prevents React.memo invalidation & Read Aloud restarts).
  const activeIndexRef = useRef(activeIndex);
  const entriesLenRef = useRef(entries.length);
  const heroBackRef = useRef(hero?.onBack);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
    entriesLenRef.current = entries.length;
    heroBackRef.current = hero?.onBack;
  });

  // Celebrate reaching the daily reading goal once per day.
  const goalRef = useRef(goal);
  const readsRef = useRef(todayReads(stats));
  useEffect(() => {
    goalRef.current = goal;
    readsRef.current = todayReads(stats);
  }, [goal, stats]);

  const recordRead = useCallback(() => {
    const before = readsRef.current;
    record("r");
    if (goalRef.current > 0 && before === goalRef.current - 1) {
      toast.show(t("goal.reached"));
    }
  }, [toast, t]);

  // Come back to where you were after visiting another tab.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || restored.current || entries.length === 0) return;
    restored.current = true;
    if (activeIndex > 0) el.scrollTo({ top: activeIndex * el.clientHeight, behavior: "instant" });
  }, [entries.length, activeIndex]);

  // Single persistent IntersectionObserver + passive scroll sync fallback so
  // fast flicks or virtualized placeholder->Plate swaps can NEVER stall activeIndex.
  // CRITICAL: depends on `hasEntries` because `<div ref={scroller}>` only mounts once entries arrive!
  const hasEntries = entries.length > 0;
  const ioRef = useRef<IntersectionObserver | null>(null);
  const observed = useRef(new WeakSet<Element>());
  useEffect(() => {
    if (!hasEntries) return;
    const el = scroller.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (list) => {
        for (const entry of list) {
          if (entry.isIntersecting) {
            const i = Number((entry.target as HTMLElement).dataset.index);
            if (!Number.isNaN(i)) setActiveIndex(i);
          }
        }
      },
      { root: el, threshold: 0.55 }
    );
    ioRef.current = io;
    observed.current = new WeakSet();
    el.querySelectorAll("[data-index]").forEach((n) => {
      observed.current.add(n);
      io.observe(n);
    });

    let raf = 0;
    const syncNow = () => {
      const h = el.clientHeight;
      if (h <= 0 || entriesLenRef.current === 0) return;
      const i = Math.round(el.scrollTop / h);
      const clamped = Math.max(0, Math.min(entriesLenRef.current - 1, i));
      if (clamped !== activeIndexRef.current) {
        setActiveIndex(clamped);
      }
    };
    const syncFromScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        syncNow();
      });
    };
    el.addEventListener("scroll", syncFromScroll, { passive: true });
    el.addEventListener("scrollend", syncNow, { passive: true });

    return () => {
      io.disconnect();
      ioRef.current = null;
      el.removeEventListener("scroll", syncFromScroll);
      el.removeEventListener("scrollend", syncNow);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [setActiveIndex, hasEntries]);

  // Re-observe whenever entries append OR activeIndex shifts (so newly materialized
  // Plate nodes replacing placeholder <section>s are always observed).
  useEffect(() => {
    if (!hasEntries) return;
    const el = scroller.current;
    const io = ioRef.current;
    if (!el || !io) return;
    el.querySelectorAll("[data-index]").forEach((n) => {
      if (!observed.current.has(n)) {
        observed.current.add(n);
        io.observe(n);
      }
    });
  }, [hasEntries, entries.length, activeIndex]);

  // Keep the runway long.
  useEffect(() => {
    if (loadMore && entries.length > 0 && activeIndex >= entries.length - 6) loadMore();
  }, [activeIndex, entries.length, loadMore]);

  // Deduplicated image preloader (CORS-safe so HTTP cache + SW cache stay warm).
  const preloaded = useRef(new Set<string>());
  useEffect(() => {
    if (saveDataEnabled()) return;
    // From the current plate itself: on first paint plate 0 is otherwise a flat tone until its image lands.
    for (let i = activeIndex; i <= activeIndex + 4; i++) {
      const e = entries[i];
      const src = e && (e.kind === "article" || e.kind === "hero") ? e.article.image?.src : undefined;
      if (src && !preloaded.current.has(src)) {
        preloaded.current.add(src);
        if (preloaded.current.size > 120) preloaded.current.clear();
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        img.src = src;
      }
    }
  }, [activeIndex, entries]);

  // Debounced, cancellable lead prefetch (only once the user settles on a plate).
  useEffect(() => {
    if (!activeArticle || saveDataEnabled()) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      prefetchLead(activeArticle.lang, activeArticle.title, ctrl.signal);
    }, 900);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeArticle]);

  // Hide the swipe hint permanently after the first scroll.
  useEffect(() => {
    if (activeIndex > 0) storage.setString(HINT_KEY, "1");
  }, [activeIndex]);

  const scrollToIndex = useCallback((i: number) => {
    const el = scroller.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: i * el.clientHeight, behavior: reduce ? "instant" : "smooth" });
  }, []);

  const step = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(entriesLenRef.current - 1, activeIndexRef.current + delta));
      scrollToIndex(next);
    },
    [scrollToIndex]
  );

  const toggleListen = useCallback(() => setListening((v) => !v), []);
  const handleHeroBack = useCallback(() => heroBackRef.current?.(), []);

  const save = useCallback(
    (a: Article) => {
      const nowSaved = toggleSave(a);
      if (nowSaved) {
        signal({ lang: a.lang, title: a.title, topic: a.topic, thumb: a.image?.src, desc: a.description }, "save");
        record("s");
      }
      toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
    },
    [toggleSave, toast, t, signal]
  );

  const share = useCallback((a: Article) => void shareArticle(a, t, toast.show), [t, toast.show]);

  const read = useCallback(
    (a: Article) => {
      signal({ lang: a.lang, title: a.title, topic: a.topic, thumb: a.image?.src, desc: a.description }, "read");
      recordRead();
      seedArticle(a);
      open({ lang: a.lang, title: a.title });
    },
    [open, signal, recordRead]
  );

  const deeper = useCallback((a: Article) => navigate(pageLink(a.lang, a.title)), [navigate]);
  const fromPage = useCallback((lang: Article["lang"], title: string) => navigate(pageLink(lang, title)), [navigate]);
  const toTopic = useCallback((topic: string) => navigate(`/topic?t=${encodeURIComponent(topic)}`), [navigate]);

  const handleLess = useCallback(
    (a: Article) => {
      signal({ lang: a.lang, title: a.title, topic: a.topic }, "less");
      onLess?.(a);
      toast.show(t("feed.lessToast"));
      step(1);
    },
    [signal, onLess, toast, t, step]
  );

  const answer = useCallback(
    (key: string, i: number, correct: number) => {
      if (onQuizAnswer) {
        onQuizAnswer(key, i, correct);
      } else {
        setLocalAnswers((prev) => {
          if (key in prev) return prev;
          setLocalStreak((s) => (i === correct ? s + 1 : 0));
          return { ...prev, [key]: i };
        });
      }
      record("q");
      if (i === correct) record("c");
    },
    [onQuizAnswer]
  );

  // Read aloud, then roll on to the next plate. Stable `step` prevents restarts on `loadMore`.
  const activeKey = active?.key;
  useEffect(() => {
    if (!listening || !canSpeak) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    if (!active) return;
    if (active.kind !== "article" && active.kind !== "hero") {
      const timer = window.setTimeout(() => step(1), 600);
      return () => window.clearTimeout(timer);
    }
    const a = active.article;
    const u = new SpeechSynthesisUtterance([a.title, a.description, a.extract].filter(Boolean).join(". "));
    u.lang = a.lang;
    u.rate = 1.02;
    u.onend = () => step(1);
    synth.speak(u);
    return () => {
      u.onend = null;
      synth.cancel();
    };
    // Keyed by activeKey so background array appends never restart speech.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, activeKey, step]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  // Taste from behaviour: lingering is interest, a flick past is not.
  // Excludes background tab time via visibilitychange.
  const shown = useRef<{ index: number; at: number; hiddenMs: number; hiddenSince: number | null } | null>(null);
  useEffect(() => {
    const onVis = () => {
      const s = shown.current;
      if (!s) return;
      if (document.hidden) {
        s.hiddenSince = performance.now();
      } else if (s.hiddenSince !== null) {
        s.hiddenMs += performance.now() - s.hiddenSince;
        s.hiddenSince = null;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    const now = performance.now();
    const prev = shown.current;
    if (prev && prev.index !== activeIndex) {
      const entry = entries[prev.index];
      const extraHidden = prev.hiddenSince !== null ? now - prev.hiddenSince : 0;
      const visibleMs = now - prev.at - prev.hiddenMs - extraHidden;
      if (entry?.kind === "article" && visibleMs > 0 && visibleMs < 180000) {
        const a = entry.article;
        const ref = { lang: a.lang, title: a.title, topic: a.topic };
        if (visibleMs > 6000) {
          signal(ref, "dwell");
          recordRead();
        } else if (visibleMs < 1200 && activeIndex > prev.index) {
          signal(ref, "skip");
        }
      }
    }
    if (!prev || prev.index !== activeIndex) {
      shown.current = { index: activeIndex, at: now, hiddenMs: 0, hiddenSince: document.hidden ? now : null };
    }
  }, [activeIndex, entries, signal, recordRead]);

  // Desktop keyboard: j/k or arrows, s to save, enter/o to read, 1-4 to answer quiz.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readerOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const onBody = document.activeElement === document.body || document.activeElement === null;
      switch (e.key) {
        case "ArrowDown":
        case "j":
        case "PageDown":
          e.preventDefault();
          step(1);
          break;
        case "ArrowUp":
        case "k":
        case "PageUp":
          e.preventDefault();
          step(-1);
          break;
        case "1":
        case "2":
        case "3":
        case "4":
          if (active?.kind === "quiz" && !(active.key in answers)) {
            const n = Number(e.key) - 1;
            if (n < active.quiz.options.length) answer(active.key, n, active.quiz.correct);
          }
          break;
        case "s":
          if (activeArticle) save(activeArticle);
          break;
        case "o":
          if (activeArticle) read(activeArticle);
          break;
        case "Enter":
          if (activeArticle && onBody) read(activeArticle);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readerOpen, active, activeArticle, answers, answer, step, save, read]);

  if (entries.length === 0) {
    return (
      <div className="feed" aria-busy={!failed}>
        <div className="feed-item">
          {failed ? (
            <div className="grid max-w-sm justify-items-center gap-4 px-8 text-center">
              <WifiOff size={36} className="text-muted" />
              <h1 className="section-title">{t("feed.errorTitle")}</h1>
              <p className="text-muted">{t("feed.errorBody")}</p>
              <button type="button" className="btn btn-primary" onClick={retry}>
                {t("feed.retry")}
              </button>
            </div>
          ) : (
            <FeedSkeleton label={t("feed.loading")} />
          )}
        </div>
      </div>
    );
  }

  return (
    <>
    <div ref={scroller} className="feed" role="region" aria-roledescription="carousel" aria-label={label} tabIndex={-1}>
      {entries.map((entry, i) => {
        const near = Math.abs(i - activeIndex) <= WINDOW;
        if (!near) {
          return <section key={entry.key} className="feed-item" data-index={i} data-active={false} />;
        }
        switch (entry.kind) {
          case "article":
            return (
              <Plate
                key={entry.key}
                article={entry.article}
                index={i}
                active={i === activeIndex}
                near
                saved={isSaved(entry.article.id)}
                first={i === 0}
                last={i === entries.length - 1}
                whyKind={entry.article.source?.kind}
                whyText={whyText(entry.article, t)}
                onSave={save}
                onShare={share}
                onRead={read}
                onStep={step}
                onDeeper={deeper}
                onTopic={toTopic}
                onFromPage={fromPage}
                onLess={onLess ? handleLess : undefined}
                canListen={canSpeak}
                listening={listening}
                onListen={toggleListen}
              />
            );
          case "quiz":
            return (
              <QuizPlate
                key={entry.key}
                entryKey={entry.key}
                quiz={entry.quiz}
                index={i}
                active={i === activeIndex}
                near
                answer={answers[entry.key]}
                quizStreak={quizStreak}
                onAnswer={answer}
                onRead={read}
                onStep={step}
              />
            );
          case "picture":
            return (
              <PicturePlate
                key={entry.key}
                picture={entry.picture}
                index={i}
                active={i === activeIndex}
                near
                first={i === 0}
                last={i === entries.length - 1}
                onStep={step}
              />
            );
          case "hero":
            return (
              <PageHero
                key={entry.key}
                article={entry.article}
                index={i}
                active={i === activeIndex}
                near
                following={!!hero?.following}
                onFollow={hero?.onFollow}
                onRead={hero?.onRead === false ? undefined : read}
                onBack={handleHeroBack}
                related={hero?.related}
                onOpenRelated={deeper}
                stat={hero?.stat}
              />
            );
          case "end":
            return (
              <section key={entry.key} className="feed-item" data-index={i} data-active={i === activeIndex}>
                {renderEnd?.()}
              </section>
            );
        }
      })}

      {loadMore && (
        <section className="feed-item" aria-live="polite">
          {failed ? (
            <div className="grid justify-items-center gap-4 px-8 text-center">
              <p className="text-muted">{t("feed.errorBody")}</p>
              <button type="button" className="btn btn-primary" onClick={retry}>
                {t("feed.retry")}
              </button>
            </div>
          ) : (
            <div className="grid justify-items-center gap-4 text-muted">
              <div className="spinner" role="status" aria-label={t("a11y.loading")} />
              <p>{loading ? t("feed.loadingMore") : null}</p>
            </div>
          )}
        </section>
      )}

      {showHint && (
        <div className="swipe-hint" aria-hidden="true">
          {coarsePointer && <ChevronUp size={18} />}
          {coarsePointer ? t("feed.hint") : t("feed.shortcuts")}
        </div>
      )}
    </div>
    {/* Stays mounted under the Reader: CSS hides it only after the sheet has slid over it. */}
    <FeedCompanion entries={entries} activeIndex={activeIndex} onJump={scrollToIndex} />
    </>
  );
}

function FeedSkeleton({ label }: { label: string }) {
  return (
    <div className="plate !bg-surface" role="status" aria-label={label}>
      <div className="plate-body !pb-10">
        <div className="skeleton mb-4 h-11 w-4/5 !rounded-xl" />
        <div className="skeleton mb-2 h-11 w-3/5 !rounded-xl" />
        <div className="mt-6 grid gap-2.5">
          <div className="skeleton h-4 w-full" />
          <div className="skeleton h-4 w-11/12" />
          <div className="skeleton h-4 w-2/3" />
        </div>
      </div>
    </div>
  );
}

function whyText(article: Article, t: TFunction): string | undefined {
  const src = article.source;
  if (!src) return undefined;
  if (src.kind === "topic") return t("feed.why.topic", { topic: t(`topics.${src.topic}`) });
  if (src.kind === "link") return t("feed.why.link", { title: src.from });
  if (src.kind === "day") return src.year ? t("feed.why.day", { year: src.year }) : t("feed.why.today");
  return t("feed.why.random");
}
