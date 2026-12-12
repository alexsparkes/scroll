import { memo, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Play, WifiOff } from "lucide-react";
import { resizeThumb, type Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

export interface GridTab {
  id: string;
  label: string;
  count?: number;
}

interface Props {
  name: string;
  blurb?: string;
  avatar?: string;
  articles: Article[];
  loading: boolean;
  failed: boolean;
  /** Absent on a finite tab (e.g. Saved): the wall simply stops. */
  loadMore?: () => void;
  retry: () => void;
  onOpen: (articleIndex: number) => void;
  /** Leave out to hide the "Scroll through" button. */
  onScrollThrough?: () => void;
  onBack: () => void;
  /** Extra header controls (follow, how much of this shows in your feed). */
  actions?: ReactNode;
  tabs?: GridTab[];
  tab?: string;
  onTab?: (id: string) => void;
  /** Shown when there is nothing to list and nothing left to load. */
  empty?: string;
  label: string;
}

/** A subject laid out like a profile: who it is, ways in, then every article at once as portrait tiles. */
export function TopicGrid({
  name,
  blurb,
  avatar,
  articles,
  loading,
  failed,
  loadMore,
  retry,
  onOpen,
  onScrollThrough,
  onBack,
  actions,
  tabs,
  tab,
  onTab,
  empty,
  label,
}: Props) {
  const { t } = useTranslation();
  const sentinel = useRef<HTMLDivElement>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const uid = useId();
  const tabEls = useRef<(HTMLButtonElement | null)[]>([]);

  // Tabs follow the standard pattern: one tab stop, arrows/Home/End move between tabs and select them.
  const onTabKey = (e: KeyboardEvent, i: number) => {
    if (!tabs || tabs.length < 2) return;
    const last = tabs.length - 1;
    const to =
      e.key === "ArrowRight" ? (i === last ? 0 : i + 1)
      : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab?.(tabs[to].id);
    tabEls.current[to]?.focus();
  };

  // Keep the wall growing: re-arm after every batch so a tall screen never stalls half-empty.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !loadMore || failed || articles.length === 0) return;
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "0px 0px 900px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [articles.length, failed, loadMore]);

  const first = articles.length === 0 && loading && !failed;
  const more = articles.length > 0 && loading && !!loadMore;

  return (
    <div className="page topic-page">
      <button type="button" className="topic-back" onClick={onBack}>
        <ArrowLeft size={20} aria-hidden="true" />
        {t("pages.back")}
      </button>

      <header className="topic-head">
        <span className="topic-avatar" style={{ "--tone": toneFor(name) } as React.CSSProperties} aria-hidden="true">
          {avatar && !avatarFailed ? (
            <img src={avatar} alt="" decoding="async" crossOrigin="anonymous" onError={() => setAvatarFailed(true)} />
          ) : (
            <span>{initialOf(name)}</span>
          )}
        </span>
        <div className="topic-head-text">
          <h1 className="topic-title">{name}</h1>
          {blurb && <p className="topic-blurb">{blurb}</p>}
          <div className="topic-actions">
            {onScrollThrough && (
              <button type="button" className="btn btn-primary" onClick={onScrollThrough} disabled={articles.length === 0}>
                <Play size={16} aria-hidden="true" />
                {t("topic.scroll")}
              </button>
            )}
            {actions}
          </div>
        </div>
      </header>

      {tabs && (
        <div className="topic-tabs" role="tablist" aria-label={label}>
          {tabs.map((x, i) => (
            <button
              key={x.id}
              ref={(el) => {
                tabEls.current[i] = el;
              }}
              id={`${uid}-tab-${x.id}`}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              aria-controls={`${uid}-panel`}
              tabIndex={tab === x.id ? 0 : -1}
              onClick={() => onTab?.(x.id)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {x.label}
              {x.count !== undefined && x.count > 0 && <span className="tnum">{x.count}</span>}
            </button>
          ))}
        </div>
      )}

      <div
        id={`${uid}-panel`}
        role={tabs ? "tabpanel" : undefined}
        aria-labelledby={tabs && tab ? `${uid}-tab-${tab}` : undefined}
      >
        <ul className="topic-grid" data-tabbed={tabs ? "" : undefined} aria-label={label}>
          {articles.map((a, i) => (
            <li key={a.id} style={{ "--i": i % 18 } as React.CSSProperties}>
              <TopicTile article={a} onOpen={() => onOpen(i)} />
            </li>
          ))}
          {/* Placeholders hold the wall's final shape while loading, so nothing jumps when tiles arrive. */}
          {(first || more) &&
            Array.from({ length: first ? 24 : 8 }, (_, i) => (
              <li key={`s${i}`} aria-hidden="true">
                <div className="topic-tile topic-tile-skeleton skeleton" />
              </li>
            ))}
        </ul>
      </div>

      {failed ? (
        <div className="topic-foot">
          <WifiOff size={28} className="text-muted" aria-hidden="true" />
          <p className="text-muted">{t("feed.errorBody")}</p>
          <button type="button" className="btn btn-primary" onClick={retry}>
            {t("feed.retry")}
          </button>
        </div>
      ) : articles.length === 0 && !loading ? (
        empty && (
          <div className="topic-foot">
            <p className="topic-empty">{empty}</p>
          </div>
        )
      ) : (
        <div ref={sentinel} className="topic-foot" aria-live="polite" />
      )}
    </div>
  );
}

const TopicTile = memo(function TopicTile({ article, onOpen }: { article: Article; onOpen: () => void }) {
  const img = article.image;
  const primary = img ? resizeThumb(img.src, 500) : undefined;
  const fallback = img?.fallbackSrc ?? (img && primary !== img.src ? img.src : undefined);
  const [state, setState] = useState<"primary" | "fallback" | "failed">("primary");
  const src = state === "primary" ? primary : state === "fallback" ? fallback : undefined;

  return (
    <button
      type="button"
      className="topic-tile"
      style={{ "--tone": toneFor(article.title) } as React.CSSProperties}
      onClick={onOpen}
    >
      {src ? (
        <img
          className="topic-tile-img"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={() => setState(state === "primary" && fallback && fallback !== primary ? "fallback" : "failed")}
        />
      ) : (
        <span className="topic-tile-initial" aria-hidden="true">
          {initialOf(article.title)}
        </span>
      )}
      <span className="topic-tile-text">
        <span className="topic-tile-title">{article.title}</span>
        {article.description && <span className="topic-tile-desc">{article.description}</span>}
      </span>
    </button>
  );
});
