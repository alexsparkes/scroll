import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Bookmark, ChevronDown, ChevronUp, Heart, Network, Share, Sparkles, Volume2, VolumeX } from "lucide-react";
import type { Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";
import { hash } from "../lib/hash";
import { TopicIcon } from "./TopicIcon";
import { topicImage, useTopicImages } from "../lib/useTopicImages";

/** A short, striking first sentence, used for the occasional pull-quote plate. */
function pullQuote(extract: string): string | null {
  const first = extract.split(/(?<=[.!?。])\s*/)[0]?.trim() ?? "";
  return first.length >= 50 && first.length <= 170 ? first : null;
}

interface PlateProps {
  article: Article;
  index: number;
  active: boolean;
  near: boolean;
  saved: boolean;
  first: boolean;
  last: boolean;
  whyKind?: "topic" | "link" | "day" | "random";
  whyText?: string;
  onSave: (a: Article) => void;
  onShare: (a: Article) => void;
  onRead: (a: Article) => void;
  onStep: (delta: number) => void;
  onDeeper: (a: Article) => void;
  /** Read-aloud mode (hidden where the browser has no speech synthesis). */
  canListen: boolean;
  listening: boolean;
  onListen: () => void;
}

/** "Because you like" plain, then the topic itself as a small chip with its icon. */
function WhyTopic({ topic }: { topic: string }) {
  const { t } = useTranslation();
  const img = topicImage(useTopicImages(), topic);
  const mark = "\u0001";
  const [before, after] = t("feed.why.topic", { topic: mark }).split(mark);
  return (
    <>
      {before.trim() && <span className="plate-chip">{before.trim()}</span>}
      <span className="topic-pill">
        <span className="topic-dot" aria-hidden="true">
          {img ? <img src={img} alt="" decoding="async" /> : <TopicIcon topic={topic} size={12} />}
        </span>
        {t(`topics.${topic}`)}
      </span>
      {after?.trim() && <span className="plate-chip">{after.trim()}</span>}
    </>
  );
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
  onDeeper,
  canListen,
  listening,
  onListen,
}: PlateProps) {
  const { t } = useTranslation();
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = !!article.image && !imageFailed;
  const quote = !hasImage && hash(article.title) % 3 === 0 ? pullQuote(article.extract) : null;

  // Double-tap anywhere on the plate to save, like a double-tap to like.
  const [burst, setBurst] = useState<{ x: number; y: number; n: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const d = down.current;
    down.current = null;
    if (!d || (e.target as HTMLElement).closest("button, a, input")) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
    const prev = tap.current;
    const now = performance.now();
    if (prev && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 48) {
      tap.current = null;
      const rect = e.currentTarget.getBoundingClientRect();
      setBurst({ x: e.clientX - rect.left, y: e.clientY - rect.top, n: now });
      if (!saved) onSave(article);
      navigator.vibrate?.(12);
    } else {
      tap.current = { x: e.clientX, y: e.clientY, t: now, moved: false };
    }
  };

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
          <article
            className="plate"
            style={{ "--tone": toneFor(article.title) } as React.CSSProperties}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
          >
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
              {whyText && (whyKind === "topic" || whyKind === "day") ? (
                <span className="plate-why-row">
                  <Sparkles size={14} aria-hidden="true" className="plate-chip" />
                  {whyKind === "topic" && article.topic ? (
                    <WhyTopic topic={article.topic} />
                  ) : (
                    <span className="plate-chip">{whyText}</span>
                  )}
                </span>
              ) : (
                <span />
              )}
              <span className="flex items-center gap-3">
                {article.minutes > 0 && (
                  <span className="plate-chip plate-time">{t("feed.readTime", { count: article.minutes })}</span>
                )}
                {canListen && active && (
                  <button
                    type="button"
                    className="plate-chip plate-listen"
                    aria-pressed={listening}
                    aria-label={listening ? t("tools.listenStop") : t("tools.listen")}
                    onClick={onListen}
                  >
                    {listening ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                )}
              </span>
            </div>

            {quote && (
              <blockquote className="plate-pull rise" style={{ "--d": 1 } as React.CSSProperties}>
                {quote}
              </blockquote>
            )}

            {burst && (
              <Heart
                key={burst.n}
                className="plate-burst"
                size={96}
                fill="currentColor"
                style={{ left: burst.x - 48, top: burst.y - 48 }}
                aria-hidden="true"
              />
            )}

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
              {!quote && (
                <p
                  className="plate-extract rise"
                  style={{ "--d": 2 } as React.CSSProperties}
                >
                  {article.extract}
                </p>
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
            <button type="button" className="act" onClick={() => onDeeper(article)}>
              <span className="act-disc">
                <Network size={23} />
              </span>
              <span>{t("pages.deeper")}</span>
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
