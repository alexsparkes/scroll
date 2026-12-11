import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Play, WifiOff } from "lucide-react";
import { resizeThumb, type Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

interface Props {
  name: string;
  blurb: string;
  avatar?: string;
  articles: Article[];
  loading: boolean;
  failed: boolean;
  loadMore: () => void;
  retry: () => void;
  onOpen: (articleIndex: number) => void;
  onScrollThrough: () => void;
  onBack: () => void;
}

/** A topic laid out like a profile: who it is, one way in, then every article at once as portrait tiles. */
export function TopicGrid({ name, blurb, avatar, articles, loading, failed, loadMore, retry, onOpen, onScrollThrough, onBack }: Props) {
  const { t } = useTranslation();
  const sentinel = useRef<HTMLDivElement>(null);

  // Keep the wall growing: re-arm after every batch so a tall screen never stalls half-empty.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || failed || articles.length === 0) return;
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "0px 0px 900px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [articles.length, failed, loadMore]);

  return (
    <div className="page topic-page">
      <button type="button" className="icon-btn topic-back" onClick={onBack} aria-label={t("pages.back")}>
        <ArrowLeft size={22} />
      </button>

      <header className="topic-head">
        <span className="topic-avatar" style={{ "--tone": toneFor(name) } as React.CSSProperties} aria-hidden="true">
          {avatar ? <img src={avatar} alt="" decoding="async" crossOrigin="anonymous" /> : <span>{initialOf(name)}</span>}
        </span>
        <div className="topic-head-text">
          <h1 className="topic-title">{name}</h1>
          <p className="topic-blurb">{blurb}</p>
          <div className="topic-actions">
            <button type="button" className="btn btn-primary" onClick={onScrollThrough} disabled={articles.length === 0}>
              <Play size={16} aria-hidden="true" />
              {t("topic.scroll")}
            </button>
          </div>
        </div>
      </header>

      <ul className="topic-grid" aria-label={t("topic.label", { topic: name })}>
        {articles.map((a, i) => (
          <li key={a.id} style={{ "--i": i % 18 } as React.CSSProperties}>
            <TopicTile article={a} onOpen={() => onOpen(i)} />
          </li>
        ))}
        {articles.length === 0 &&
          !failed &&
          Array.from({ length: 12 }, (_, i) => (
            <li key={`s${i}`} aria-hidden="true">
              <div className="topic-tile topic-tile-skeleton skeleton" />
            </li>
          ))}
      </ul>

      {failed ? (
        <div className="topic-foot">
          <WifiOff size={28} className="text-muted" aria-hidden="true" />
          <p className="text-muted">{t("feed.errorBody")}</p>
          <button type="button" className="btn btn-primary" onClick={retry}>
            {t("feed.retry")}
          </button>
        </div>
      ) : (
        <div ref={sentinel} className="topic-foot" aria-live="polite">
          {loading && articles.length > 0 && <div className="spinner" role="status" aria-label={t("a11y.loading")} />}
        </div>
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
