import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, BookOpen, Check, ChevronDown, Plus } from "lucide-react";
import type { Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

interface Props {
  article: Article;
  index: number;
  active: boolean;
  near: boolean;
  following: boolean;
  onFollow: () => void;
  onRead: (a: Article) => void;
  onBack: () => void;
}

/** The first plate of a Page: the subject itself, with Follow. Everything after it is related reading. */
export const PageHero = memo(function PageHero({ article, index, active, near, following, onFollow, onRead, onBack }: Props) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const hasImage = !!article.image && !failed;

  return (
    <section className="feed-item" data-index={index} data-active={active} aria-roledescription="slide" aria-label={article.title}>
      {near && (
        <article className="plate" style={{ "--tone": toneFor(article.title) } as React.CSSProperties}>
          {hasImage ? (
            <img className="plate-img" src={article.image!.src} alt="" decoding="async" onError={() => setFailed(true)} draggable={false} />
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
            <h1 className="rise" style={{ "--d": 0 } as React.CSSProperties}>
              <span className="plate-title">{article.title}</span>
            </h1>
            {article.description && (
              <p className="plate-desc rise" style={{ "--d": 1 } as React.CSSProperties}>
                {article.description}
              </p>
            )}
            <p className="plate-extract rise" data-open="false" style={{ "--d": 2 } as React.CSSProperties}>
              {article.extract}
            </p>
            <div className="hero-actions rise" style={{ "--d": 3 } as React.CSSProperties}>
              <button type="button" className={`btn ${following ? "" : "btn-primary"}`} aria-pressed={following} onClick={onFollow}>
                {following ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                {following ? t("pages.following") : t("pages.follow")}
              </button>
              <button type="button" className="btn" onClick={() => onRead(article)}>
                <BookOpen size={16} aria-hidden="true" /> {t("feed.read")}
              </button>
            </div>
            <p className="hero-hint rise" style={{ "--d": 4 } as React.CSSProperties}>
              <ChevronDown size={16} aria-hidden="true" /> {t("pages.swipe")}
            </p>
          </div>
        </article>
      )}
    </section>
  );
});
