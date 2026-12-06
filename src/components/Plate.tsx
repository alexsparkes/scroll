import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Bookmark, ChevronDown, ChevronUp, Link2, Share, Shuffle, Sparkles } from "lucide-react";
import type { Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

interface PlateProps {
  article: Article;
  index: number;
  active: boolean;
  near: boolean;
  saved: boolean;
  first: boolean;
  last: boolean;
  whyKind?: "topic" | "link" | "random";
  whyText?: string;
  onSave: (a: Article) => void;
  onShare: (a: Article) => void;
  onRead: (a: Article) => void;
  onStep: (delta: number) => void;
}

export const Plate = memo(function Plate({
  article,
  index,
  active,
  near,
  saved,
  first,
  last,
  whyKind,
  whyText,
  onSave,
  onShare,
  onRead,
  onStep,
}: PlateProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = !!article.image && !imageFailed;
  const long = article.extract.length > 150;

  return (
    <section
      className="feed-item"
      data-index={index}
      data-active={active}
      aria-roledescription="slide"
      aria-label={t("feed.position", { n: index + 1 })}
    >
      {near && (
        <>
          <article className="plate" style={{ "--tone": toneFor(article.title) } as React.CSSProperties}>
            {hasImage ? (
              <img
                className="plate-img"
                src={article.image!.src}
                alt=""
                width={article.image!.width}
                height={article.image!.height}
                decoding="async"
                fetchPriority={active ? "high" : "auto"}
                onError={() => setImageFailed(true)}
                draggable={false}
              />
            ) : (
              <span className="plate-initial" aria-hidden="true">
                {initialOf(article.title)}
              </span>
            )}
            <div className="plate-scrim" aria-hidden="true" />

            <div className="plate-meta">
              <span className="plate-chip tnum">№ {index + 1}</span>
              {article.minutes > 0 && (
                <span className="plate-chip">{t("feed.readTime", { count: article.minutes })}</span>
              )}
            </div>

            <div className="plate-body">
              <h2 className="rise" style={{ "--d": 0 } as React.CSSProperties}>
                <button type="button" className="plate-title" onClick={() => onRead(article)}>
                  {article.title}
                </button>
              </h2>
              {article.description && (
                <p className="plate-desc rise" style={{ "--d": 1 } as React.CSSProperties}>
                  {article.description}
                </p>
              )}
              <p
                className="plate-extract rise"
                data-open={open}
                style={{ "--d": 2 } as React.CSSProperties}
              >
                {article.extract}
              </p>
              {whyText && whyKind && (
                <p className="plate-why rise" style={{ "--d": 4 } as React.CSSProperties}>
                  {whyKind === "topic" ? <Sparkles size={14} /> : whyKind === "link" ? <Link2 size={14} /> : <Shuffle size={14} />}
                  <span>{whyText}</span>
                </p>
              )}
              {long && (
                <button
                  type="button"
                  className="plate-more rise"
                  style={{ "--d": 3 } as React.CSSProperties}
                  aria-expanded={open}
                  onClick={() => setOpen((v) => !v)}
                >
                  {open ? t("feed.less") : t("feed.more")}
                </button>
              )}
            </div>
          </article>

          <div className="plate-actions">
            <button
              type="button"
              className="act act-step"
              aria-label={t("feed.previous")}
              disabled={first}
              onClick={() => onStep(-1)}
            >
              <span className="act-disc">
                <ChevronUp size={22} />
              </span>
            </button>
            <button
              type="button"
              className="act"
              aria-pressed={saved}
              onClick={() => onSave(article)}
            >
              <span className="act-disc">
                <Bookmark size={24} />
              </span>
              <span>{saved ? t("feed.saved") : t("feed.save")}</span>
            </button>
            <button type="button" className="act" onClick={() => onShare(article)}>
              <span className="act-disc">
                <Share size={23} />
              </span>
              <span>{t("feed.share")}</span>
            </button>
            <button type="button" className="act" onClick={() => onRead(article)}>
              <span className="act-disc">
                <BookOpen size={23} />
              </span>
              <span>{t("feed.read")}</span>
            </button>
            <button
              type="button"
              className="act act-step"
              aria-label={t("feed.next")}
              disabled={last}
              onClick={() => onStep(1)}
            >
              <span className="act-disc">
                <ChevronDown size={22} />
              </span>
            </button>
          </div>
        </>
      )}
    </section>
  );
});
