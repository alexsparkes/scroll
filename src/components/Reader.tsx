import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Bookmark, ExternalLink, Share, X } from "lucide-react";
import { ReadingSettings } from "./ReadingSettings";
import { useReader, type ReaderTarget } from "../state/reader";
import { useSaved } from "../state/saved";
import { useToast } from "../state/toast";
import { useProfile } from "../state/profile";
import {
  articleId,
  fetchArticleHtml,
  fetchLeadHtml,
  fetchSummary,
  wikiUrl,
  type Article,
  type LangCode,
  type WikiImage,
} from "../lib/wiki";
import { prepareArticleHtml } from "../lib/sanitize";
import { shareArticle } from "../lib/share";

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
  error?: boolean;
}

const cache = new Map<string, Detail>();
/** Opening sections fetched ahead of time for the plate you are looking at. */
const leadCache = new Map<string, string>();
// eslint-disable-next-line react-refresh/only-export-components
export function prefetchLead(lang: LangCode, title: string) {
  const id = articleId(lang, title);
  if (cache.has(id) || leadCache.has(id)) return;
  leadCache.set(id, "");
  fetchLeadHtml(lang, title)
    .then((raw) => {
      leadCache.set(id, prepareArticleHtml(raw));
      if (leadCache.size > 30) leadCache.delete(leadCache.keys().next().value as string);
    })
    .catch(() => leadCache.delete(id));
}
const remember = (id: string, detail: Detail) => {
  cache.delete(id);
  cache.set(id, detail);
  if (cache.size > 8) cache.delete(cache.keys().next().value as string);
};

/** The in-app article reader. Slides over whatever you were looking at. */
export function Reader() {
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
  const { isSaved, toggleSave } = useSaved();
  const toast = useToast();
  const { signal } = useProfile();
  const [result, setResult] = useState<Partial | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [aa, setAa] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const trail = useRef<ReaderTarget[]>([]);
  const [trailTitle, setTrailTitle] = useState<string | null>(null);

  const key = articleId(target.lang, target.title);

  // Lock the page behind the sheet; hand focus back when it closes.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    document.documentElement.classList.add("reader-open");
    sheet.current?.focus();
    return () => {
      document.documentElement.classList.remove("reader-open");
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const cached = attempt === 0 ? cache.get(key) : undefined;

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    if (cached) return;
    const ctrl = new AbortController();
    const merge = (patch: Partial) =>
      setResult((prev) => (prev && prev.key === key && prev.attempt === attempt ? { ...prev, ...patch } : patch));
    // Header first (fast), body when the full HTML lands (big pages take seconds).
    const summary = fetchSummary(target.lang, target.title, ctrl.signal);
    summary
      .then((s) => merge({ key, attempt, article: s.article, hero: s.hero }))
      .catch(() => undefined);
    // The opening section arrives quickly even for huge articles: show it while the rest loads.
    let fullDone = false;
    fetchLeadHtml(target.lang, target.title, ctrl.signal)
      .then((raw) => {
        if (fullDone) return;
        const html = prepareArticleHtml(raw);
        if (html.trim()) merge({ key, attempt, html, partial: true });
      })
      .catch(() => undefined);
    Promise.all([summary, fetchArticleHtml(target.lang, target.title, ctrl.signal)])
      .then(([s, raw]) => {
        fullDone = true;
        const html = prepareArticleHtml(raw);
        remember(key, { article: s.article, hero: s.hero, html });
        merge({ key, attempt, article: s.article, hero: s.hero, html, partial: false });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") merge({ key, attempt, error: true });
      });
    return () => ctrl.abort();
    // `target` identity changes with the URL; `key` is its stable form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const live = result && result.key === key && result.attempt === attempt ? result : null;
  const warmLead = leadCache.get(key);
  const view: { article?: Article; hero?: WikiImage; html?: string; partial?: boolean; error?: boolean } = cached
    ? cached
    : live?.html
      ? live
      : { ...live, ...(warmLead ? { html: warmLead, partial: true } : null) };
  const loadingBody = !view.html && !view.error;

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setScrolled(el.scrollTop > 240);
    const max = el.scrollHeight - el.clientHeight;
    progress.current?.style.setProperty("--p", String(max > 0 ? Math.min(1, el.scrollTop / max) : 0));
  }, []);

  const goTo = useCallback(
    (next: ReaderTarget) => {
      trail.current.push(target);
      setTrailTitle(target.title);
      signal({ lang: next.lang, title: next.title }, "read");
      open(next, { replace: true });
    },
    [open, target, signal]
  );

  const goBack = useCallback(() => {
    const prev = trail.current.pop();
    setTrailTitle(trail.current.at(-1)?.title ?? null);
    if (prev) open(prev, { replace: true });
  }, [open]);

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
  const external = wikiUrl(target.lang, article.title);

  return (
    <>
      <div className="reader-scrim" onClick={close} aria-hidden="true" />
      <div
        ref={sheet}
        className="reader"
        role="dialog"
        aria-modal="true"
        aria-label={article.title}
        tabIndex={-1}
      >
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
            <button type="button" className="icon-btn" onClick={close} aria-label={t("reader.close")}>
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
              if (nowSaved) signal({ lang: article.lang, title: article.title }, "save");
              toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
            }}
          >
            <Bookmark size={22} className={saved ? "fill-accent text-accent" : undefined} />
          </button>
          <button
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
            onClick={() => shareArticle(article, t, toast.show)}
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
            <button type="button" className="icon-btn" onClick={close} aria-label={t("reader.close")}>
              <X size={22} />
            </button>
          )}
          <div ref={progress} className="reader-progress" aria-hidden="true" />
          {aa && (
            <div className="reader-aa-panel" role="group" aria-label={t("reading.aa")}>
              <ReadingSettings compact />
            </div>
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
              {view.hero ? (
                <div className="reader-hero">
                  <img src={view.hero.src} alt="" width={view.hero.width} height={view.hero.height} />
                </div>
              ) : loadingBody && !view.article ? (
                <div className="skeleton !rounded-none" style={{ height: "26dvh" }} />
              ) : null}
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
                  <footer className="reader-foot">
                    <p>{t("reader.license")}</p>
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
            </article>
          )}
        </div>
      </div>
    </>
  );
}
