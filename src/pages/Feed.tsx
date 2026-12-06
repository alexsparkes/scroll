import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ChevronUp, WifiOff } from "lucide-react";
import { useFeed } from "../state/feed";
import { useSaved } from "../state/saved";
import { useReader } from "../state/reader";
import { useProfile } from "../state/profile";
import { useToast } from "../state/toast";
import { Plate } from "../components/Plate";
import { shareArticle } from "../lib/share";
import { storage } from "../lib/storage";
import type { Article } from "../lib/wiki";

const WINDOW = 3; // plates rendered either side of the active one
const HINT_KEY = "scroll.hint.seen";

export default function Feed() {
  const { t } = useTranslation();
  const { items, loading, failed, activeIndex, setActiveIndex, start, loadMore, retry } = useFeed();
  const { isSaved, toggleSave } = useSaved();
  const { current: readerOpen, open } = useReader();
  const toast = useToast();
  const { signal } = useProfile();
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  useEffect(() => start(), [start]);

  // Come back to where you were after visiting another tab.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || restored.current || items.length === 0) return;
    restored.current = true;
    if (activeIndex > 0) el.scrollTo({ top: activeIndex * el.clientHeight, behavior: "instant" });
  }, [items.length, activeIndex]);

  // Which plate is on screen. IntersectionObserver instead of scrollTop math,
  // so resizes, rotation and mobile toolbars can't throw it off.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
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
  }, [items.length, setActiveIndex]);

  // Keep the runway long.
  useEffect(() => {
    if (items.length > 0 && activeIndex >= items.length - 6) loadMore();
  }, [activeIndex, items.length, loadMore]);

  // Warm the next images so swiping never shows an empty plate.
  useEffect(() => {
    for (let i = activeIndex + 1; i <= activeIndex + 3; i++) {
      const src = items[i]?.image?.src;
      if (src) {
        const img = new Image();
        img.decoding = "async";
        img.src = src;
      }
    }
  }, [activeIndex, items]);

  // The hint only teaches once.
  useEffect(() => {
    if (activeIndex > 0) storage.setString(HINT_KEY, "1");
  }, [activeIndex]);
  const showHint = activeIndex === 0 && !storage.getString(HINT_KEY);

  const scrollToIndex = useCallback((i: number) => {
    const el = scroller.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: i * el.clientHeight, behavior: reduce ? "instant" : "smooth" });
  }, []);

  const step = useCallback(
    (delta: number) => scrollToIndex(Math.max(0, Math.min(items.length - 1, activeIndex + delta))),
    [scrollToIndex, activeIndex, items.length]
  );

  const save = useCallback(
    (a: Article) => {
      const nowSaved = toggleSave(a);
      if (nowSaved) signal({ lang: a.lang, title: a.title, topic: a.topic }, "save");
      toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
    },
    [toggleSave, toast, t, signal]
  );
  const share = useCallback((a: Article) => shareArticle(a, t, toast.show), [t, toast.show]);
  const read = useCallback(
    (a: Article) => {
      signal({ lang: a.lang, title: a.title, topic: a.topic }, "read");
      open({ lang: a.lang, title: a.title });
    },
    [open, signal]
  );

  // Taste from behaviour: lingering is interest, a flick past is not.
  const shown = useRef<{ index: number; at: number } | null>(null);
  useEffect(() => {
    const now = performance.now();
    const prev = shown.current;
    if (prev && prev.index !== activeIndex) {
      const article = items[prev.index];
      const ms = now - prev.at;
      if (article && !document.hidden && ms < 180000) {
        const ref = { lang: article.lang, title: article.title, topic: article.topic };
        if (ms > 6000) signal(ref, "dwell");
        else if (ms < 1200 && activeIndex > prev.index) signal(ref, "skip");
      }
    }
    if (!prev || prev.index !== activeIndex) shown.current = { index: activeIndex, at: now };
  }, [activeIndex, items, signal]);

  // Desktop keyboard: j/k or arrows, s to save, enter/o to read.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readerOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const onBody = document.activeElement === document.body || document.activeElement === null;
      const article = items[activeIndex];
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
        case "s":
          if (article) save(article);
          break;
        case "o":
          if (article) read(article);
          break;
        case "Enter":
          if (article && onBody) read(article);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readerOpen, items, activeIndex, step, save, read]);

  if (items.length === 0) {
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
    <div
      ref={scroller}
      className="feed"
      role="region"
      aria-roledescription="carousel"
      aria-label={t("nav.home")}
      tabIndex={-1}
    >
      {items.map((article, i) => (
        <Plate
          key={article.id}
          article={article}
          index={i}
          active={i === activeIndex}
          near={Math.abs(i - activeIndex) <= WINDOW}
          saved={isSaved(article.id)}
          first={i === 0}
          last={i === items.length - 1}
          whyKind={article.source?.kind}
          whyText={whyText(article, t)}
          onSave={save}
          onShare={share}
          onRead={read}
          onStep={step}
        />
      ))}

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
  return t("feed.why.random");
}
