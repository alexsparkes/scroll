import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search as SearchIcon, X } from "lucide-react";
import { fetchSearch, pageToArticle, visibleMostRead, type Article, type LangCode } from "../lib/wiki";
import { useSettings } from "../state/settings";
import { useLang } from "../lib/useLang";
import { useFeatured } from "../lib/useFeatured";
import { storage } from "../lib/storage";
import { ArticleRow } from "../components/ArticleRow";
import { Thumb } from "../components/Thumb";
import { useReader } from "../state/reader";

const RECENT_KEY = "scroll.recent";

function loadRecent(): string[] {
  const raw = storage.get<unknown>(RECENT_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 8);
}

type Results =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "done"; query: string; items: Article[] };

interface Outcome {
  query: string;
  lang: LangCode;
  items?: Article[];
}

export default function Search() {
  const { t } = useTranslation();
  const lang = useLang();
  const { open } = useReader();
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const input = useRef<HTMLInputElement>(null);
  const { state: featured } = useFeatured();
  const { safeFeed } = useSettings();

  // Desktop: focus on arrival and on "/". Phones: don't throw the keyboard up.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey) return;
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Debounced, cancellable search: a slow answer can never overwrite a newer one.
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      fetchSearch(lang, q, ctrl.signal)
        .then((items) => setOutcome({ query: q, lang, items }))
        .catch((e: Error) => {
          if (e.name !== "AbortError") setOutcome({ query: q, lang });
        });
    }, 320);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, lang]);

  // Idle with no query; otherwise whatever the latest answer is (dimmed while stale).
  const stale = !!outcome && (outcome.query !== q || outcome.lang !== lang);
  const results: Results = !q
    ? { status: "idle" }
    : !outcome || outcome.lang !== lang
      ? { status: "loading" }
      : outcome.items
        ? { status: "done", query: outcome.query, items: outcome.items }
        : { status: "error" };

  const remember = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...recent.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
    setRecent(next);
    storage.set(RECENT_KEY, next);
  };

  const trendingLang = featured.status === "ready" ? featured.data.lang : lang;
  const trending =
    featured.status === "ready"
      ? visibleMostRead(featured.data.feed.mostread?.articles ?? [], trendingLang, safeFeed, 8)
      : [];

  return (
    <div className="page !pt-0">
      <div className="sticky top-0 z-10 -mx-5 bg-bg px-5 pt-[calc(env(safe-area-inset-top)+28px)] pb-4 lg:-mx-12 lg:px-12 lg:pt-16">
        <h1 className="page-title mb-6">{t("search.title")}</h1>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            remember(query);
            input.current?.blur();
          }}
          className="relative"
        >
          <SearchIcon
            size={22}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (!next.trim()) setOutcome(null);
            }}
            placeholder={t("search.placeholder")}
            aria-label={t("search.placeholder")}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-14 w-full rounded-2xl border border-line bg-surface pr-12 pl-12 text-lg text-ink placeholder:text-muted focus:border-accent focus:outline-none focus-visible:outline-none"
          />
          {query && (
            <button
              type="button"
              className="icon-btn absolute top-1/2 right-1.5 -translate-y-1/2"
              aria-label={t("search.clear")}
              onClick={() => {
                setQuery("");
                setOutcome(null);
                input.current?.focus();
              }}
            >
              <X size={20} />
            </button>
          )}
        </form>
      </div>

      <div aria-live="polite" aria-busy={stale} className={`pt-2 transition-opacity duration-200 ${stale ? "opacity-50" : ""}`}>
        {results.status === "loading" && (
          <div role="status" aria-label={t("search.searching")} className="grid grid-cols-[minmax(0,1fr)] gap-5 pt-4 lg:grid-cols-2 lg:gap-x-14">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex gap-4">
                <div className="skeleton h-[84px] w-[84px] flex-none !rounded-xl" />
                <div className="grid flex-1 content-center gap-2.5">
                  <div className="skeleton h-6 w-3/5" />
                  <div className="skeleton h-4 w-4/5" />
                </div>
              </div>
            ))}
          </div>
        )}

        {results.status === "error" && <p className="pt-6 text-ink-2">{t("search.error")}</p>}

        {results.status === "done" && results.items.length === 0 && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 pt-10">
            <p className="font-display text-3xl">{t("search.noResults", { query: results.query })}</p>
            <p className="text-muted">{t("search.noResultsHint")}</p>
          </div>
        )}

        {results.status === "done" && results.items.length > 0 && (
          <>
            <p className="pt-2 pb-1 text-sm font-semibold text-muted">
              {t("search.results", { count: results.items.length })}
            </p>
            <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-x-14 p-0 lg:grid-cols-2" onClickCapture={() => remember(results.query)}>
              {results.items.map((a) => (
                <ArticleRow key={a.id} article={a} />
              ))}
            </ul>
          </>
        )}

        {results.status === "idle" && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-12 pt-6">
            {recent.length > 0 && (
              <section aria-labelledby="recent-h">
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 id="recent-h" className="section-title">
                    {t("search.recent")}
                  </h2>
                  <button
                    type="button"
                    className="py-2 text-sm font-semibold text-muted underline underline-offset-4"
                    onClick={() => {
                      setRecent([]);
                      storage.remove(RECENT_KEY);
                    }}
                  >
                    {t("search.clearRecent")}
                  </button>
                </div>
                <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                  {recent.map((r) => (
                    <li key={r}>
                      <button type="button" className="btn !min-h-10" onClick={() => setQuery(r)}>
                        {r}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {trending.length > 0 && (
              <section aria-labelledby="trend-h">
                <h2 id="trend-h" className="section-title mb-2">
                  {t("search.trending")}
                </h2>
                <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] p-0 lg:grid-cols-2 lg:gap-x-14">
                  {trending.map((p, i) => {
                    const a = pageToArticle(p, trendingLang);
                    return (
                      <li key={p.title} className="border-b border-line">
                        <button
                          type="button"
                          className="row-open w-full !items-center !py-3.5"
                          onClick={() => open({ lang: trendingLang, title: a.title })}
                        >
                          <span className="w-7 flex-none text-center font-display text-2xl text-muted tnum">{i + 1}</span>
                          <Thumb article={a} size={48} />
                          <span className="min-w-0 flex-1">
                            <span className="row-name block truncate font-display text-[1.375rem] leading-tight">{a.title}</span>
                            {a.description && <span className="block truncate text-sm text-muted">{a.description}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
