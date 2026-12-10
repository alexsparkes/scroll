import { memo, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Heart,
  Link2,
  MinusCircle,
  Network,
  Share,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cleanHook, type Article } from "../lib/wiki";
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
  onTopic: (topic: string) => void;
  onFromPage?: (lang: Article["lang"], title: string) => void;
  onLess?: (a: Article) => void;
  /** Read-aloud mode (hidden where the browser has no speech synthesis). */
  canListen: boolean;
  listening: boolean;
  onListen: () => void;
}

/** The topic as a chip with its picture. Tap it for a feed of just that topic. */
function WhyTopic({ topic, onTopic }: { topic: string; onTopic: (topic: string) => void }) {
  const { t } = useTranslation();
  const img = topicImage(useTopicImages(), topic);
  const name = t(`topics.${topic}`);
  return (
    <button
      type="button"
      className="topic-pill"
      onClick={() => onTopic(topic)}
      aria-label={t("topic.more", { topic: name })}
      title={t("feed.why.topic", { topic: name })}
    >
      <span className="topic-dot" aria-hidden="true">
        {img ? <img src={img} alt="" decoding="async" crossOrigin="anonymous" /> : <TopicIcon topic={topic} size={12} />}
      </span>
      {name}
      <ChevronRight size={14} aria-hidden="true" className="topic-go" />
    </button>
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
  onTopic,
  onFromPage,
  onLess,
  canListen,
  listening,
  onListen,
}: PlateProps) {
  const { t } = useTranslation();
  const [imgState, setImgState] = useState<{ src: string; mode: "fallback" | "failed" } | null>(null);
  const rawImg = article.image;
  const imgSrc =
    rawImg && imgState?.src === rawImg.src
      ? imgState.mode === "fallback"
        ? rawImg.fallbackSrc
        : undefined
      : rawImg?.src;
  const hasImage = !!imgSrc;
  const hook = useMemo(() => cleanHook(article.extract), [article.extract]);
  const quote = !hasImage && hash(article.title) % 3 === 0 ? pullQuote(hook) : null;

  // Double-tap anywhere on the plate to save, like a double-tap to like.
  const [burst, setBurst] = useState<{ x: number; y: number; n: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);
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
      tap.current = { x: e.clientX, y: e.clientY, t: now };
    }
  };

  const linkFrom = article.source?.kind === "link" ? article.source.from : undefined;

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
                src={imgSrc}
                alt=""
                width={article.image!.width}
                height={article.image!.height}
                decoding="async"
                crossOrigin="anonymous"
                fetchPriority={active ? "high" : "auto"}
                onError={() => {
                  const orig = article.image!.src;
                  if (imgSrc === orig && article.image!.fallbackSrc && article.image!.fallbackSrc !== orig) {
                    setImgState({ src: orig, mode: "fallback" });
                  } else {
                    setImgState({ src: orig, mode: "failed" });
                  }
                }}
                draggable={false}
              />
            ) : (
              <span className="plate-initial" aria-hidden="true">
                {initialOf(article.title)}
              </span>
            )}
            <div className="plate-scrim" aria-hidden="true" />

            <div className="plate-meta">
              {whyText && (whyKind === "topic" || whyKind === "day" || whyKind === "link") ? (
                <span className="plate-why-row">
                  {whyKind === "topic" && article.topic ? (
                    <WhyTopic topic={article.topic} onTopic={onTopic} />
                  ) : whyKind === "link" && linkFrom && onFromPage ? (
                    <button
                      type="button"
                      className="topic-pill"
                      onClick={() => onFromPage(article.lang, linkFrom)}
                      title={whyText}
                    >
                      <span className="topic-dot" aria-hidden="true">
                        <Link2 size={13} />
                      </span>
                      <span className="max-w-[160px] truncate">{linkFrom}</span>
                      <ChevronRight size={14} aria-hidden="true" className="topic-go" />
                    </button>
                  ) : (
                    <>
                      <Sparkles size={14} aria-hidden="true" className="plate-chip" />
                      <span className="plate-chip">{whyText}</span>
                    </>
                  )}
                </span>
              ) : (
                <span />
              )}
              <span className="flex items-center gap-2.5">
                {article.minutes > 0 && (
                  <span className="plate-chip plate-time">{t("feed.readTime", { count: article.minutes })}</span>
                )}
                {onLess && active && (
                  <button
                    type="button"
                    className="plate-chip plate-listen"
                    aria-label={t("feed.lessLikeThis")}
                    title={t("feed.lessLikeThis")}
                    onClick={() => onLess(article)}
                  >
                    <MinusCircle size={18} />
                  </button>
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
              {!quote && hook && (
                <button
                  type="button"
                  className="plate-extract plate-extract-btn rise"
                  style={{ "--d": 2 } as React.CSSProperties}
                  onClick={() => onRead(article)}
                >
                  {hook}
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
