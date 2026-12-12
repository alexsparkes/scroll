import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Bookmark, Check, ExternalLink, Network, Plus, Route as RouteIcon, Share, X } from "lucide-react";
import { ReadingSettings } from "./ReadingSettings";
import { useReader, type ReaderTarget } from "../state/reader";
import { useSaved } from "../state/saved";
import { useToast } from "../state/toast";
import { useProfile } from "../state/profile";
import { record } from "../state/stats";
import {
  articleId,
  fetchArticleHtml,
  fetchSummary,
  wikiUrl,
  type Article,
  type WikiImage,
} from "../lib/wiki";
import { getLeadHtml, getSeed } from "../lib/readerCache";
import { prepareArticleHtml } from "../lib/sanitize";
import { shareArticle, shareText } from "../lib/share";
import { pageLink, trailLink } from "../lib/links";

interface Detail {
  article: Article;
  hero?: WikiImage;
  html: string;
}

interface Partial {
  key: string;
  attempt: number;
  article?: Article;
  hero?: WikiImage;
  html?: string;
  /** The html is only the opening section; the rest is still on its way. */
  partial?: boolean;
  /** Full article fetch failed while lead HTML is still visible. */
  fullFailed?: boolean;
  error?: boolean;
}

const cache = new Map<string, Detail>();
const remember = (id: string, detail: Detail) => {
  cache.delete(id);
  cache.set(id, detail);
  if (cache.size > 8) cache.delete(cache.keys().next().value as string);
};

/** The in-app article reader. Slides over whatever you were looking at. */
export default function Reader() {
  const { current, open, close } = useReader();
  if (!current) return null;
  return <ReaderSheet key="sheet" target={current} open={open} close={close} />;
}

function ReaderSheet({
  target,
  open,
  close,
}: {
  target: ReaderTarget;
  open: (t: ReaderTarget, o?: { replace?: boolean }) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isSaved, toggleSave } = useSaved();
  const toast = useToast();
  const { signal, follow, unfollow, isFollowing } = useProfile();
  const [result, setResult] = useState<Partial | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [aa, setAa] = useState(false);
  const [heroState, setHeroState] = useState<{ src: string; mode: "fallback" | "hidden" } | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const aaBtn = useRef<HTMLButtonElement>(null);
  const aaPanel = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const [trail, setTrail] = useState<ReaderTarget[]>([]);
  // Contents: the article's own section headings, read back from the rendered body.
  const [toc, setToc] = useState<string[]>([]);
  const [activeToc, setActiveToc] = useState(-1);
  const tocCount = useRef(0);
  const trailTitle = trail.at(-1)?.title ?? null;

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  /** Slide the reader sheet out smoothly (down on mobile, right on desktop) before unmounting. */
  const animateClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setAa(false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const el = sheet.current;
    if (reduce || !el) {
      close();
      return;
    }
    const isDesktop = window.innerWidth >= 1024;
    // Bring the feed and its margin note back first, so they are already in place behind the sliding sheet.
    document.documentElement.classList.add("reader-closing");
    // Clear entrance animation fill so inline transform transition takes effect cleanly.
    el.style.animation = "none";
    void el.offsetHeight;
    el.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = isDesktop ? "translateX(100%)" : "translateY(100%)";
    if (scrim.current) {
      scrim.current.style.animation = "none";
      scrim.current.style.transition = "opacity 200ms ease";
      scrim.current.style.opacity = "0";
    }
    closeTimerRef.current = window.setTimeout(close, 230);
  }, [close]);

  // Natural mobile drag-down-to-dismiss for the Reader sheet.
  const sheetDrag = useRef<{ y0: number; x0: number; t0: number; dy: number; active: boolean; locked: boolean } | null>(null);
  const onSheetTouchStart = useCallback((e: React.TouchEvent) => {
    if (window.innerWidth >= 1024 || e.touches.length !== 1 || closingRef.current) return;
    if (aaPanel.current?.contains(e.target as Node)) return;
    const touch = e.touches[0];
    const inHeader = !!(e.target as HTMLElement).closest(".reader-bar, .reader-grab");
    const atTop = (scroller.current?.scrollTop ?? 0) <= 1;
    if (!inHeader && !atTop) return;
    sheetDrag.current = { y0: touch.clientY, x0: touch.clientX, t0: performance.now(), dy: 0, active: false, locked: false };
  }, []);
  const onSheetTouchMove = useCallback((e: React.TouchEvent) => {
    const d = sheetDrag.current;
    if (!d || d.locked || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dy = touch.clientY - d.y0;
    const dx = Math.abs(touch.clientX - d.x0);
    if (!d.active) {
      if (dy < 8) {
        if (dy < -8 || dx > 12) d.locked = true;
        return;
      }
      if (dx > dy) {
        d.locked = true;
        return;
      }
      d.active = true;
    }
    if (dy < 0) return;
    d.dy = dy;
    const el = sheet.current;
    if (el) {
      el.style.animation = "none";
      el.style.transition = "none";
      el.style.transform = `translateY(${dy}px)`;
    }
    if (scrim.current) {
      scrim.current.style.animation = "none";
      scrim.current.style.opacity = String(Math.max(0.15, 1 - dy / 420));
    }
  }, []);
  const onSheetTouchEnd = useCallback(() => {
    const d = sheetDrag.current;
    sheetDrag.current = null;
    if (!d || !d.active) return;
    const el = sheet.current;
    const dt = Math.max(1, performance.now() - d.t0);
    const velocity = d.dy / dt;
    if (d.dy > 110 || velocity > 0.55) {
      closingRef.current = true;
      if (el) {
        el.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "translateY(100%)";
      }
      if (scrim.current) {
        scrim.current.style.transition = "opacity 180ms ease";
        scrim.current.style.opacity = "0";
      }
      closeTimerRef.current = window.setTimeout(close, 190);
    } else {
      if (el) {
        el.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "";
      }
      if (scrim.current) {
        scrim.current.style.transition = "opacity 220ms ease";
        scrim.current.style.opacity = "";
      }
    }
  }, [close]);

  // Natural mobile drag-down-to-dismiss for the Aa bottom sheet.
  const aaDrag = useRef<{ y0: number; t0: number; dy: number; active: boolean } | null>(null);
  const onAaTouchStart = useCallback((e: React.TouchEvent) => {
    if (window.innerWidth >= 640 || e.touches.length !== 1) return;
    const panel = aaPanel.current;
    const inGrab = !!(e.target as HTMLElement).closest(".sheet-grab");
    if (!inGrab && panel && panel.scrollTop > 1) return;
    aaDrag.current = { y0: e.touches[0].clientY, t0: performance.now(), dy: 0, active: false };
  }, []);
  const onAaTouchMove = useCallback((e: React.TouchEvent) => {
    const d = aaDrag.current;
    if (!d || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - d.y0;
    if (!d.active) {
      if (dy < 8) return;
      d.active = true;
    }
    if (dy < 0) return;
    d.dy = dy;
    if (aaPanel.current) {
      aaPanel.current.style.animation = "none";
      aaPanel.current.style.transition = "none";
      aaPanel.current.style.transform = `translateY(${dy}px)`;
    }
  }, []);
  const onAaTouchEnd = useCallback(() => {
    const d = aaDrag.current;
    aaDrag.current = null;
    if (!d || !d.active) return;
    const panel = aaPanel.current;
    const velocity = d.dy / Math.max(1, performance.now() - d.t0);
    if (d.dy > 80 || velocity > 0.5) {
      if (panel) {
        panel.style.transition = "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)";
        panel.style.transform = "translateY(100%)";
      }
      window.setTimeout(() => setAa(false), 170);
    } else if (panel) {
      panel.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      panel.style.transform = "";
    }
  }, []);

  const key = articleId(target.lang, target.title);

  // Lock the page behind the sheet; hand focus back when it closes.
  // Layout effect: the sheet's width depends on this class, so it must land before first paint.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    document.documentElement.classList.add("reader-open");
    sheet.current?.focus();
    return () => {
      document.documentElement.classList.remove("reader-open", "reader-closing");
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  // Escape closes Aa panel first, then slides the Reader sheet out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (aa) {
        setAa(false);
        aaBtn.current?.focus();
      } else {
        animateClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [animateClose, aa]);

  // Clicking or tapping anywhere outside the Aa panel closes it immediately.
  useEffect(() => {
    if (!aa) return;
    const onOutside = (e: PointerEvent) => {
      const node = e.target as Node | null;
      if (!node) return;
      if (aaPanel.current?.contains(node) || aaBtn.current?.contains(node)) return;
      setAa(false);
    };
    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [aa]);

  const cached = attempt === 0 ? cache.get(key) : undefined;
  // What the list or plate already knew: title, description and image on the first frame.
  const seed = getSeed(target.lang, target.title);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    if (cached) return;
    const ctrl = new AbortController();
    let hasLead = false;
    let fullDone = false;

    const merge = (patch: Partial) =>
      setResult((prev) => (prev && prev.key === key && prev.attempt === attempt ? { ...prev, ...patch } : patch));

    // Summary first (fast header + metadata).
    const summary = fetchSummary(target.lang, target.title, ctrl.signal);
    summary
      .then((s) => merge({ key, attempt, article: s.article, hero: s.hero }))
      .catch(() => undefined);

    // Reuse any prefetched or in-flight lead HTML instead of issuing a duplicate request.
    getLeadHtml(target.lang, target.title, ctrl.signal)
      .then((raw) => {
        if (fullDone || ctrl.signal.aborted) return;
        const html = prepareArticleHtml(raw);
        if (html.trim()) {
          hasLead = true;
          merge({ key, attempt, html, partial: true });
        }
      })
      .catch(() => undefined);

    Promise.all([summary, fetchArticleHtml(target.lang, target.title, ctrl.signal)])
      .then(([s, raw]) => {
        if (ctrl.signal.aborted) return;
        fullDone = true;
        const html = prepareArticleHtml(raw);
        remember(key, { article: s.article, hero: s.hero, html });
        merge({ key, attempt, article: s.article, hero: s.hero, html, partial: false, fullFailed: false });
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        // Keep the opening section readable if full HTML failed!
        if (hasLead) {
          merge({ key, attempt, partial: false, fullFailed: true });
        } else {
          merge({ key, attempt, error: true });
        }
      });

    return () => ctrl.abort();
    // `target` identity changes with the URL; `key` is its stable form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const live = result && result.key === key && result.attempt === attempt ? result : null;
  const view: {
    article?: Article;
    hero?: WikiImage;
    html?: string;
    partial?: boolean;
    fullFailed?: boolean;
    error?: boolean;
  } = cached ? cached : { ...(seed ? { article: seed, hero: seed.image } : null), ...live };
  const loadingBody = !view.html && !view.error;

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setScrolled(el.scrollTop > 240);
    const max = el.scrollHeight - el.clientHeight;
    progress.current?.style.setProperty("--p", String(max > 0 ? Math.min(1, el.scrollTop / max) : 0));
    if (tocCount.current >= 3) {
      const line = el.getBoundingClientRect().top + 120;
      let idx = -1;
      el.querySelectorAll(".prose-wiki h2").forEach((h, i) => {
        if (h.getBoundingClientRect().top <= line) idx = i;
      });
      setActiveToc(idx);
    }
  }, []);

  // Rebuild the contents whenever the body changes (lead first, then the full article).
  useEffect(() => {
    const heads = scroller.current?.querySelectorAll(".prose-wiki h2");
    const list = heads ? Array.from(heads, (h) => (h.textContent ?? "").trim()).filter(Boolean) : [];
    tocCount.current = list.length;
    setToc((prev) => (prev.length === list.length && prev.every((x, i) => x === list[i]) ? prev : list));
  }, [view.html, view.partial]);

  const jumpTo = useCallback((i: number) => {
    const el = scroller.current;
    if (!el) return;
    setActiveToc(i);
    if (i < 0) {
      el.scrollTo({ top: 0 });
      return;
    }
    // Sections off-screen are size-estimated (content-visibility), so settle once more after layout.
    const go = () => {
      const h = el.querySelectorAll(".prose-wiki h2")[i];
      if (!h) return;
      el.scrollTo({ top: h.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 24 });
    };
    go();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        go();
        // Keyboard users land in the section they chose, not back on the contents list.
        const h = el.querySelectorAll<HTMLElement>(".prose-wiki h2")[i];
        if (h) {
          h.tabIndex = -1;
          h.focus({ preventScroll: true });
        }
      })
    );
  }, []);

  const goTo = useCallback(
    (next: ReaderTarget) => {
      // The link being followed is about to be replaced; keep focus inside the reader instead of losing it.
      sheet.current?.focus({ preventScroll: true });
      setTrail((prev) => [...prev, target]);
      signal({ lang: next.lang, title: next.title }, "read");
      record("r");
      open(next, { replace: true });
    },
    [open, target, signal]
  );

  const goBack = useCallback(() => {
    const prev = trail.at(-1);
    sheet.current?.focus({ preventScroll: true });
    setTrail((cur) => cur.slice(0, -1));
    if (prev) open(prev, { replace: true });
  }, [open, trail]);

  const onBodyClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a) return;
      const wiki = a.getAttribute("data-wiki");
      if (wiki) {
        e.preventDefault();
        goTo({ lang: target.lang, title: wiki });
      } else if (a.getAttribute("href") === "#") {
        e.preventDefault();
      }
    },
    [goTo, target.lang]
  );

  const article: Article = view.article ?? {
    id: key,
    lang: target.lang,
    title: target.title,
    extract: "",
    minutes: 0,
  };
  const saved = isSaved(article.id);
  const following = isFollowing(article.lang, article.title);
  const external = wikiUrl(target.lang, article.title);
  const fullChain = [...trail, target];

  const shareTrail = () => {
    const url = trailLink(fullChain);
    const chainText = fullChain.map((step) => step.title).join(" → ");
    void shareText(
      t("trail.title"),
      t("trail.shareText", { chain: chainText }),
      url,
      t("trail.copied"),
      t("share.failed"),
      toast.show
    );
  };

  const heroSrc =
    view.hero && heroState?.src === view.hero.src
      ? heroState.mode === "fallback"
        ? view.hero.fallbackSrc
        : undefined
      : view.hero?.src;

  return (
    <>
      <div ref={scrim} className="reader-scrim" onClick={animateClose} aria-hidden="true" />
      <div
        ref={sheet}
        className="reader"
        role="dialog"
        aria-modal="true"
        aria-label={article.title}
        tabIndex={-1}
        onTouchStart={onSheetTouchStart}
        onTouchMove={onSheetTouchMove}
        onTouchEnd={onSheetTouchEnd}
        onTouchCancel={onSheetTouchEnd}
      >
        <div className="reader-grab" aria-hidden="true">
          <span />
        </div>
        <div className="reader-bar" data-scrolled={scrolled}>
          {trailTitle ? (
            <button
              type="button"
              className="icon-btn"
              onClick={goBack}
              aria-label={t("reader.back", { title: trailTitle })}
            >
              <ArrowLeft size={22} />
            </button>
          ) : (
            <button type="button" className="icon-btn" onClick={animateClose} aria-label={t("reader.close")}>
              <X size={22} />
            </button>
          )}
          <div className="reader-bar-title" aria-hidden="true">
            {article.title}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={saved}
            aria-label={saved ? t("reader.unsave") : t("reader.save")}
            disabled={!view.article}
            onClick={() => {
              const nowSaved = toggleSave(article);
              if (nowSaved) {
                signal({ lang: article.lang, title: article.title }, "save");
                record("s");
              }
              toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
            }}
          >
            <Bookmark size={22} className={saved ? "fill-accent text-accent" : undefined} />
          </button>
          <button
            ref={aaBtn}
            type="button"
            className="icon-btn reader-aa"
            aria-pressed={aa}
            aria-expanded={aa}
            aria-label={t("reading.aa")}
            onClick={() => setAa((v) => !v)}
          >
            Aa
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t("feed.share")}
            onClick={() => void shareArticle(article, t, toast.show)}
          >
            <Share size={21} />
          </button>
          <a
            className="icon-btn"
            href={external}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("reader.openOnWikipedia")}
            title={t("reader.openOnWikipedia")}
          >
            <ExternalLink size={21} />
          </a>
          {trailTitle && (
            <button type="button" className="icon-btn" onClick={animateClose} aria-label={t("reader.close")}>
              <X size={22} />
            </button>
          )}
          <div ref={progress} className="reader-progress" aria-hidden="true" />
          {aa && (
            <>
              <div className="reader-aa-scrim" onClick={() => setAa(false)} aria-hidden="true" />
              <div
                ref={aaPanel}
                className="reader-aa-panel"
                role="group"
                aria-label={t("reading.aa")}
                onTouchStart={onAaTouchStart}
                onTouchMove={onAaTouchMove}
                onTouchEnd={onAaTouchEnd}
                onTouchCancel={onAaTouchEnd}
              >
                <div className="sheet-grab" aria-hidden="true">
                  <span />
                </div>
                <ReadingSettings compact />
              </div>
            </>
          )}
        </div>

        <div ref={scroller} className="reader-scroll" onScroll={onScroll}>
          {view.error && (
            <div className="reader-head grid gap-4 py-16">
              <h2 className="reader-title">{t("reader.errorTitle")}</h2>
              <p className="reader-sub">{t("reader.errorBody")}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                  {t("feed.retry")}
                </button>
                <a className="btn" href={external} target="_blank" rel="noopener noreferrer">
                  {t("reader.openOnWikipedia")}
                  <ExternalLink size={16} />
                </a>
              </div>
            </div>
          )}

          {!view.error && (
            <article aria-busy={loadingBody}>
              {view.hero && heroSrc ? (
                <div className="reader-hero">
                  <img
                    src={heroSrc}
                    alt=""
                    width={view.hero.width}
                    height={view.hero.height}
                    decoding="async"
                    crossOrigin="anonymous"
                    onError={() => {
                      const orig = view.hero!.src;
                      if (heroSrc === orig && view.hero!.fallbackSrc && view.hero!.fallbackSrc !== orig) {
                        setHeroState({ src: orig, mode: "fallback" });
                      } else {
                        setHeroState({ src: orig, mode: "hidden" });
                      }
                    }}
                  />
                </div>
              ) : loadingBody && !view.article ? (
                <div className="skeleton !rounded-none" style={{ height: "26dvh" }} />
              ) : null}
              <div className="reader-layout" data-pending={loadingBody || view.partial ? "" : undefined}>
                {toc.length >= 3 && (
                  <nav className="reader-toc" aria-label={t("reader.contents")}>
                    <p className="reader-toc-title">{t("reader.contents")}</p>
                    <ul>
                      <li>
                        <button type="button" aria-current={activeToc === -1 ? "location" : undefined} onClick={() => jumpTo(-1)}>
                          {article.title}
                        </button>
                      </li>
                      {toc.map((h, i) => (
                        <li key={`${i}-${h}`}>
                          <button type="button" aria-current={activeToc === i ? "location" : undefined} onClick={() => jumpTo(i)}>
                            {h}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}
                <div className="reader-main">
                  <header className="reader-head">
                    <h1 className="reader-title">{article.title}</h1>
                    {article.description && <p className="reader-sub">{article.description}</p>}
                  </header>
                  {view.html ? (
                    <>
                      <div
                        className="prose-wiki"
                        lang={target.lang}
                        onClick={onBodyClick}
                        dangerouslySetInnerHTML={{ __html: view.html }}
                      />
                      {view.partial && (
                        <div className="prose-wiki grid gap-3 pt-2" role="status" aria-label={t("reader.loading")}>
                          {[100, 92, 100, 70].map((w, i) => (
                            <div key={i} className="skeleton" style={{ height: 16, width: `${w}%` }} />
                          ))}
                        </div>
                      )}
                      {view.fullFailed && (
                        <div className="prose-wiki pt-4">
                          <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
                            {t("feed.retry")}
                          </button>
                        </div>
                      )}
                      <footer className="reader-foot">
                        <div className="reader-actions">
                          <button
                            type="button"
                            className={`btn ${following ? "" : "btn-primary"}`}
                            aria-pressed={following}
                            onClick={() => {
                              if (following) unfollow(article.lang, article.title);
                              else follow({ lang: article.lang, title: article.title, thumb: article.image?.src, desc: article.description });
                            }}
                          >
                            {following ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                            {following ? t("pages.following") : t("pages.follow")}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              navigate(pageLink(article.lang, article.title));
                            }}
                          >
                            <Network size={16} aria-hidden="true" /> {t("pages.deeper")}
                          </button>
                          {trail.length >= 2 && (
                            <button type="button" className="btn" onClick={shareTrail}>
                              <RouteIcon size={16} aria-hidden="true" /> {t("trail.share", { count: fullChain.length })}
                            </button>
                          )}
                        </div>
                        <p className="mt-6">{t("reader.license")}</p>
                        <p className="mt-2">
                          <a
                            className="underline decoration-accent decoration-2 underline-offset-4"
                            href={external}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t("reader.viewSource")}
                          </a>
                        </p>
                      </footer>
                    </>
                  ) : (
                    <div className="prose-wiki grid gap-3 pt-6" role="status" aria-label={t("reader.loading")}>
                      {[100, 96, 100, 88, 94, 60].map((w, i) => (
                        <div key={i} className="skeleton" style={{ height: 16, width: `${w}%` }} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          )}
        </div>
      </div>
    </>
  );
}
