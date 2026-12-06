import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ChevronUp, WifiOff } from "lucide-react";
import { useSaved } from "../state/saved";
import { useReader } from "../state/reader";
import { useProfile } from "../state/profile";
import { useToast } from "../state/toast";
import { record } from "../state/stats";
import { Plate } from "./Plate";
import { QuizPlate } from "./QuizPlate";
import { PageHero } from "./PageHero";
import { PicturePlate } from "./PicturePlate";
import { prefetchLead } from "./Reader";
import { shareCard, warmCard } from "../lib/shareImage";
import { storage } from "../lib/storage";
import { pageLink } from "../lib/links";
import type { Entry } from "../lib/entries";
import type { Article } from "../lib/wiki";

const WINDOW = 3; // plates rendered either side of the active one
const HINT_KEY = "scroll.hint.seen";
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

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
  renderEnd,
  hero,
}: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isSaved, toggleSave } = useSaved();
  const { current: readerOpen, open } = useReader();
  const toast = useToast();
  const { signal } = useProfile();
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [listening, setListening] = useState(false);

  const active = entries[activeIndex];
  const activeArticle = active && (active.kind === "article" || active.kind === "hero") ? active.article : undefined;

  // Come back to where you were after visiting another tab.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || restored.current || entries.length === 0) return;
    restored.current = true;
    if (activeIndex > 0) el.scrollTo({ top: activeIndex * el.clientHeight, behavior: "instant" });
  }, [entries.length, activeIndex]);

  // Which plate is on screen. IntersectionObserver instead of scrollTop math,
  // so resizes, rotation and mobile toolbars can't throw it off.
  useEffect(() => {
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
      { root: el, threshold: 0.6 }
    );
    el.querySelectorAll("[data-index]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [entries.length, setActiveIndex]);

  // Keep the runway long.
  useEffect(() => {
    if (loadMore && entries.length > 0 && activeIndex >= entries.length - 6) loadMore();
  }, [activeIndex, entries.length, loadMore]);

  // Warm the next images so swiping never shows an empty plate, and draw the share card.
  useEffect(() => {
    for (let i = activeIndex + 1; i <= activeIndex + 5; i++) {
      const e = entries[i];
      const src = e && (e.kind === "article" || e.kind === "hero") ? e.article.image?.src : undefined;
      if (src) {
        const img = new Image();
        img.decoding = "async";
        img.src = src;
      }
    }
    if (activeArticle) {
      warmCard(activeArticle);
      prefetchLead(activeArticle.lang, activeArticle.title);
    }
  }, [activeIndex, entries, activeArticle]);

  // A tiny tick when a plate settles (where the browser allows it).
  useEffect(() => {
    if (activeIndex > 0) navigator.vibrate?.(5);
  }, [activeIndex]);

  // The hint only teaches once.
  useEffect(() => {
    if (activeIndex > 0) storage.setString(HINT_KEY, "1");
  }, [activeIndex]);
  const showHint = !!hint && activeIndex === 0 && !storage.getString(HINT_KEY);

  const scrollToIndex = useCallback((i: number) => {
    const el = scroller.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: i * el.clientHeight, behavior: reduce ? "instant" : "smooth" });
  }, []);

  const step = useCallback(
    (delta: number) => scrollToIndex(Math.max(0, Math.min(entries.length - 1, activeIndex + delta))),
    [scrollToIndex, activeIndex, entries.length]
  );

  const save = useCallback(
    (a: Article) => {
      const nowSaved = toggleSave(a);
      if (nowSaved) {
        signal({ lang: a.lang, title: a.title, topic: a.topic }, "save");
        record("s");
      }
      toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
    },
    [toggleSave, toast, t, signal]
  );
  const share = useCallback((a: Article) => void shareCard(a, t, toast.show), [t, toast.show]);
  const read = useCallback(
    (a: Article) => {
      signal({ lang: a.lang, title: a.title, topic: a.topic }, "read");
      record("r");
      open({ lang: a.lang, title: a.title });
    },
    [open, signal]
  );
  const deeper = useCallback((a: Article) => navigate(pageLink(a.lang, a.title)), [navigate]);
  const toTopic = useCallback((topic: string) => navigate(`/topic?t=${encodeURIComponent(topic)}`), [navigate]);

  const answer = useCallback((key: string, i: number, correct: number) => {
    setAnswers((prev) => (key in prev ? prev : { ...prev, [key]: i }));
    record("q");
    if (i === correct) record("c");
  }, []);

  // Read aloud, then roll on to the next plate.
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
  }, [listening, active, step]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  // Taste from behaviour: lingering is interest, a flick past is not.
  const shown = useRef<{ index: number; at: number } | null>(null);
  useEffect(() => {
    const now = performance.now();
    const prev = shown.current;
    if (prev && prev.index !== activeIndex) {
      const entry = entries[prev.index];
      const ms = now - prev.at;
      if (entry?.kind === "article" && !document.hidden && ms < 180000) {
        const a = entry.article;
        const ref = { lang: a.lang, title: a.title, topic: a.topic };
        if (ms > 6000) {
          signal(ref, "dwell");
          record("r");
        } else if (ms < 1200 && activeIndex > prev.index) signal(ref, "skip");
      }
    }
    if (!prev || prev.index !== activeIndex) shown.current = { index: activeIndex, at: now };
  }, [activeIndex, entries, signal]);

  // Desktop keyboard: j/k or arrows, s to save, enter/o to read.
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
    <div ref={scroller} className="feed" role="region" aria-roledescription="carousel" aria-label={label} tabIndex={-1}>
      {entries.map((entry, i) => {
        const near = Math.abs(i - activeIndex) <= WINDOW;
        switch (entry.kind) {
          case "article":
            return (
              <Plate
                key={entry.key}
                article={entry.article}
                index={i}
                active={i === activeIndex}
                near={near}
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
                canListen={canSpeak}
                listening={listening}
                onListen={() => setListening((v) => !v)}
              />
            );
          case "quiz":
            return (
              <QuizPlate
                key={entry.key}
                quiz={entry.quiz}
                index={i}
                active={i === activeIndex}
                near={near}
                answer={answers[entry.key]}
                onAnswer={(n) => answer(entry.key, n, entry.quiz.correct)}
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
                near={near}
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
                near={near}
                following={!!hero?.following}
                onFollow={hero?.onFollow}
                onRead={hero?.onRead === false ? undefined : read}
                onBack={() => hero?.onBack()}
                related={hero?.related}
                onOpenRelated={deeper}
                stat={hero?.stat}
              />
            );
          case "end":
            return (
              <section key={entry.key} className="feed-item" data-index={i} data-active={i === activeIndex}>
                {near && renderEnd?.()}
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
          <ChevronUp size={18} />
          {t("feed.hint")}
        </div>
      )}
    </div>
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
