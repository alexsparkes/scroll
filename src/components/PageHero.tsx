import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, BookOpen, Check, ChevronDown, Plus } from "lucide-react";
import { resizeThumb, type Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

interface Props {
  article: Article;
  index: number;
  active: boolean;
  near: boolean;
  following: boolean;
  /** Without these the Follow / Read buttons are left out (topic and surprise pages). */
  onFollow?: () => void;
  onRead?: (a: Article) => void;
  onBack: () => void;
  related?: Article[];
  onOpenRelated?: (a: Article) => void;
  /** A short line under the name, e.g. "14 related articles". */
  stat?: string;
}

/** The first plate of a Page, laid out like a profile: avatar, name, what it is, Follow, and the pages around it. */
export const PageHero = memo(function PageHero({
  article,
  index,
  active,
  near,
  following,
  onFollow,
  onRead,
  onBack,
  related = [],
  onOpenRelated,
  stat,
}: Props) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const hasImage = !!article.image && !failed;
  const rel = related.filter((a) => a.image).slice(0, 8);

  return (
    <section className="feed-item" data-index={index} data-active={active} aria-roledescription="slide" aria-label={article.title}>
      {near && (
        <article className="plate plate-hero" style={{ "--tone": toneFor(article.title) } as React.CSSProperties}>
          {hasImage ? (
            <img
              className="plate-img"
              src={article.image!.src}
              alt=""
              decoding="async"
              crossOrigin="anonymous"
              onError={() => setFailed(true)}
              draggable={false}
            />
          ) : (
            <span className="plate-initial" aria-hidden="true">
              {initialOf(article.title)}
            </span>
          )}
          <div className="plate-scrim" aria-hidden="true" />
          <div className="plate-meta">
            <button type="button" className="plate-chip plate-back" onClick={onBack}>
              <ArrowLeft size={18} aria-hidden="true" /> {t("pages.back")}
            </button>
            <span />
          </div>
          <div className="plate-body">
            <span className="hero-avatar rise" style={{ "--d": 0 } as React.CSSProperties} aria-hidden="true">
              {hasImage ? (
                <img src={resizeThumb(article.image!.src, 200)} alt="" decoding="async" crossOrigin="anonymous" />
              ) : (
                <span>{initialOf(article.title)}</span>
              )}
            </span>
            <h1 className="rise" style={{ "--d": 1 } as React.CSSProperties}>
              <span className="plate-title">{article.title}</span>
            </h1>
            {article.description && (
              <p className="plate-desc rise" style={{ "--d": 2 } as React.CSSProperties}>
                {article.description}
              </p>
            )}
            {(stat || following) && (
              <p className="hero-stat rise" style={{ "--d": 2 } as React.CSSProperties}>
                {[stat, following ? t("pages.youFollow") : null].filter(Boolean).join(" · ")}
              </p>
            )}
            {article.extract && (
              <p className="plate-extract hero-extract rise" style={{ "--d": 3 } as React.CSSProperties}>
                {article.extract}
              </p>
            )}
            {(onFollow || onRead) && (
              <div className="hero-actions rise" style={{ "--d": 3 } as React.CSSProperties}>
                {onFollow && (
                  <button type="button" className={`btn ${following ? "" : "btn-primary"}`} aria-pressed={following} onClick={onFollow}>
                    {following ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                    {following ? t("pages.following") : t("pages.follow")}
                  </button>
                )}
                {onRead && (
                  <button type="button" className="btn" onClick={() => onRead(article)}>
                    <BookOpen size={16} aria-hidden="true" /> {t("feed.read")}
                  </button>
                )}
              </div>
            )}
            {rel.length > 1 && onOpenRelated && (
              <div className="hero-related rise" style={{ "--d": 4 } as React.CSSProperties}>
                <h2 className="hero-related-h">{t("pages.related")}</h2>
                <ul>
                  {rel.map((a) => (
                    <li key={a.id}>
                      <button type="button" className="hero-rel" onClick={() => onOpenRelated(a)} lang={a.lang}>
                        <img src={resizeThumb(a.image!.src, 140)} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" />
                        <span>{a.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="hero-hint rise" style={{ "--d": 5 } as React.CSSProperties}>
              <ChevronDown size={16} aria-hidden="true" /> {t("pages.swipe")}
            </p>
          </div>
        </article>
      )}
    </section>
  );
});
