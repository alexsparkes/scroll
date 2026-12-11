import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronRight, Flame, Target, X } from "lucide-react";
import { useProfile } from "../state/profile";
import { useSaved } from "../state/saved";
import { useLang } from "../lib/useLang";
import { dayKey, streakOf, todayReads, useStats } from "../state/stats";
import { GOALS, setGoal, useGoal } from "../state/goal";
import { TOPICS, type TopicId } from "../lib/topics";
import { prefetchTopic } from "../lib/discovery";
import { topicImage, useTopicImages } from "../lib/useTopicImages";
import { toneFor } from "../lib/tone";
import { articleId, resizeThumb } from "../lib/wiki";
import { pageLink } from "../lib/links";
import type { Interest } from "../lib/profile";
import { Thumb } from "./Thumb";
import { TopicIcon } from "./TopicIcon";

const PREVIEW_TILTS = [
  "-rotate-3 group-hover:-rotate-6",
  "z-10 rotate-0 group-hover:-translate-y-0.5",
  "rotate-3 group-hover:rotate-6",
] as const;

function PreviewThumb({ url, tiltClass }: { url: string; tiltClass: string }) {
  const primary = resizeThumb(url, 320);
  const [mode, setMode] = useState<"primary" | "raw" | "failed">("primary");
  if (mode === "failed") return null;
  const src = mode === "primary" ? primary : url;
  return (
    <span
      className={`-ml-2.5 first:ml-0 block h-14 w-12 flex-none overflow-hidden rounded-xl bg-raised ring-2 ring-surface transition-transform duration-300 ease-out motion-reduce:transition-none ${tiltClass}`}
    >
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        crossOrigin="anonymous"
        onError={() => {
          if (mode === "primary" && primary !== url) setMode("raw");
          else setMode("failed");
        }}
        className="h-full w-full object-cover"
      />
    </span>
  );
}

/** "Today's five" editorial spotlight banner, with streak and today's photo previews. */
export function DailyCard({ previews }: { previews?: string[] }) {
  const { t } = useTranslation();
  const stats = useStats();
  const today = dayKey();
  const done = !!stats.daily[today];
  const score = stats.dailyScores?.[today];
  const streak = streakOf(stats);
  const thumbs = (previews ?? []).filter(Boolean).slice(0, 3);

  const subtitle = done
    ? score && score.total > 0
      ? `${t("daily.doneToday")} · ${t("daily.scoreLabel", { right: score.right, total: score.total })}`
      : t("daily.doneToday")
    : t("daily.hint");

  return (
    <Link
      to="/daily"
      className="group flex items-center justify-between gap-4 rounded-[22px] border border-line bg-surface px-5 py-4 text-ink no-underline transition-colors duration-150 hover:bg-raised active:scale-[0.99] sm:gap-6 sm:px-6 sm:py-5"
    >
      <span className="min-w-0 flex-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.09em] text-accent-ink">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          {done ? t("daily.doneToday") : t("daily.eyebrow", "Daily edition")}
        </span>
        <span className="mt-1 block font-display text-[1.875rem] leading-none sm:text-[2.125rem]">
          {t("daily.title")}
        </span>
        <span className="mt-1.5 block text-[0.9375rem] leading-snug text-muted">{subtitle}</span>
      </span>

      <span className="flex flex-none items-center gap-3 sm:gap-4">
        {thumbs.length > 0 && (
          <span className="hidden items-center pr-1 sm:flex" aria-hidden="true">
            {thumbs.map((url, idx) => (
              <PreviewThumb key={url} url={url} tiltClass={PREVIEW_TILTS[idx] ?? ""} />
            ))}
          </span>
        )}

        {streak > 0 && (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-sm font-semibold text-accent-ink tnum"
            aria-label={t("daily.streak", { count: streak })}
          >
            <Flame size={15} aria-hidden="true" />
            {streak}
          </span>
        )}

        {done ? (
          <span
            className="grid h-9 w-9 place-items-center rounded-full bg-accent text-on-accent"
            aria-hidden="true"
          >
            <Check size={18} strokeWidth={2.5} />
          </span>
        ) : (
          <ChevronRight
            size={20}
            aria-hidden="true"
            className="text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink"
          />
        )}
      </span>
    </Link>
  );
}

/** Compact header pill button showing a circular reading-goal progress ring. */
export function GoalPill({
  open,
  onToggle,
  controlsId,
}: {
  open: boolean;
  onToggle: () => void;
  controlsId?: string;
}) {
  const { t } = useTranslation();
  const goal = useGoal();
  const stats = useStats();
  const done = todayReads(stats);
  const pct = goal ? Math.min(1, done / goal) : 0;
  const R = 8;
  const C = 2 * Math.PI * R;
  const statusLabel = !goal
    ? t("goal.title")
    : done >= goal
      ? t("goal.reached")
      : t("goal.progress", { done, goal });

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={`${t("goal.title")}: ${statusLabel}`}
      className={`btn !min-h-10 !gap-2 !px-3.5 text-sm ${open ? "!border-ink !bg-raised" : ""}`}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" className="flex-none" aria-hidden="true">
        <circle cx="10" cy="10" r={R} fill="none" stroke="var(--line)" strokeWidth="2.4" />
        {goal > 0 && (
          <circle
            cx="10"
            cy="10"
            r={R}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - pct)}
            transform="rotate(-90 10 10)"
            style={{ transition: "stroke-dashoffset 500ms var(--ease-out)" }}
          />
        )}
      </svg>
      <span className="tnum">{goal ? `${Math.min(done, goal)}/${goal}` : t("goal.pill", "Goal")}</span>
    </button>
  );
}

/** Compact inline goal chooser drawer toggled from GoalPill in the Discover masthead. */
export function GoalDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const goal = useGoal();
  const stats = useStats();
  const done = todayReads(stats);
  const pct = goal ? Math.min(1, done / goal) : 0;
  const R = 16;
  const C = 2 * Math.PI * R;

  return (
    <section
      id={id}
      aria-label={t("goal.title")}
      className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-line bg-surface px-5 py-4"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="relative grid h-10 w-10 flex-none place-items-center" aria-hidden="true">
          <svg viewBox="0 0 40 40" width="40" height="40" className="absolute inset-0">
            <circle cx="20" cy="20" r={R} fill="none" stroke="var(--line)" strokeWidth="3.5" />
            <circle
              cx="20"
              cy="20"
              r={R}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - pct)}
              transform="rotate(-90 20 20)"
              style={{ transition: "stroke-dashoffset 500ms var(--ease-out)" }}
            />
          </svg>
          <span className="font-display text-base leading-none tnum">
            {goal ? Math.min(done, goal) : <Target size={15} className="text-muted" />}
          </span>
        </div>
        <div className="min-w-0">
          <p className="font-display text-[1.5rem] leading-none">{t("goal.title")}</p>
          <p className="mt-1 text-sm text-muted" aria-live="polite">
            {!goal ? t("goal.hint") : done >= goal ? t("goal.reached") : t("goal.progress", { done, goal })}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="segmented segmented-sm" role="group" aria-label={t("goal.set")}>
          {GOALS.map((g) => (
            <button key={g} type="button" aria-pressed={goal === g} onClick={() => setGoal(g)}>
              {g === 0 ? t("goal.off") : t("goal.perDay", { count: g })}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn !h-9 !w-9"
          onClick={onClose}
          aria-label={t("lists.close")}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

function TopicTile({ id, label, img }: { id: TopicId; label: string; img?: string }) {
  const lang = useLang();
  const primary = img ? resizeThumb(img, 480) : undefined;
  const [failedState, setFailedState] = useState<{ img: string; mode: "raw" | "failed" } | null>(null);
  const src =
    primary && img
      ? failedState?.img === img
        ? failedState.mode === "raw"
          ? img
          : undefined
        : primary
      : undefined;

  return (
    <Link
      to={`/topic?t=${id}`}
      onPointerEnter={() => prefetchTopic(lang, id)}
      onFocus={() => prefetchTopic(lang, id)}
      onTouchStart={() => prefetchTopic(lang, id)}
      className="group relative block aspect-[4/3] overflow-hidden rounded-2xl border border-line no-underline transition-transform duration-200 ease-out active:scale-[0.98]"
      style={{ background: toneFor(id) }}
    >
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={() => {
            if (!img) return;
            if (primary && src === primary && img !== primary) {
              setFailedState({ img, mode: "raw" });
            } else {
              setFailedState({ img, mode: "failed" });
            }
          }}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.07] motion-reduce:transition-none"
        />
      )}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to top, oklch(0.1 0.01 60 / 0.88) 0%, oklch(0.1 0.01 60 / 0.36) 52%, oklch(0.1 0.01 60 / 0.06) 100%)",
        }}
      />
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 px-3 pb-2.5 pt-6 text-[var(--plate-ink)]">
        <TopicIcon topic={id} size={15} strokeWidth={2.2} className="flex-none opacity-90" aria-hidden="true" />
        <span className="truncate font-display text-[1.25rem] leading-none tracking-[-0.005em] [text-shadow:0_1px_10px_oklch(0_0_0/0.45)]">
          {label}
        </span>
      </span>
    </Link>
  );
}

/** Illustrated topic showcase ("Browse by topic"). */
export function TopicStrip() {
  const { t } = useTranslation();
  const images = useTopicImages();
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? TOPICS : TOPICS.slice(0, 12);

  return (
    <section aria-labelledby="topics-h">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="topics-h" className="section-title">
          {t("discover.topics", "Browse by topic")}
        </h2>
        {TOPICS.length > 12 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-sm font-semibold text-accent-ink underline-offset-4 hover:underline"
          >
            {showAll ? t("feed.less") : t("discover.showAllTopics", "Show all topics")}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {visible.map((topic) => (
          <TopicTile
            key={topic.id}
            id={topic.id}
            label={t(`topics.${topic.id}`)}
            img={topicImage(images, topic.id)}
          />
        ))}
      </div>
    </section>
  );
}

/** Pages you follow, or, until you follow any, pages from what you have read. */
export function YourPages() {
  const { t } = useTranslation();
  const lang = useLang();
  const { profile } = useProfile();
  const { saved } = useSaved();
  const savedById = useMemo(() => new Map(saved.map((a) => [a.id, a])), [saved]);

  const mine = profile.following.filter((f) => f.lang === lang);
  const suggested = mine.length
    ? []
    : profile.interests.filter((i) => i.lang === lang).slice(0, 6);
  const list: Interest[] = mine.length ? mine : suggested;
  if (list.length === 0) return null;

  return (
    <section aria-labelledby="pages-h">
      <h2 id="pages-h" className="section-title">
        {mine.length ? t("pages.yours") : t("pages.suggested")}
      </h2>
      {!mine.length && <p className="mt-1 text-muted">{t("pages.suggestedHint")}</p>}
      <ul className="m-0 mt-5 grid list-none grid-cols-[minmax(0,1fr)] p-0 sm:grid-cols-2 sm:gap-x-8">
        {list.map((p) => {
          const savedMatch = savedById.get(articleId(p.lang, p.title));
          const image = p.thumb
            ? { src: p.thumb, width: 84, height: 84 }
            : savedMatch?.image;
          const desc = p.desc || savedMatch?.description;
          return (
            <li key={p.title} className="border-b border-line">
              <Link to={pageLink(p.lang, p.title)} className="row-open !py-3.5">
                <Thumb article={{ title: p.title, image }} size={56} />
                <span className="min-w-0 flex-1">
                  <span className="row-name block truncate font-display text-[1.375rem] leading-tight">{p.title}</span>
                  {desc && <span className="block truncate text-sm text-muted">{desc}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A gentle daily reading goal with a progress ring (used in Options / More). */
export function GoalCard() {
  const { t } = useTranslation();
  const goal = useGoal();
  const stats = useStats();
  const done = todayReads(stats);
  const pct = goal ? Math.min(1, done / goal) : 0;
  const R = 26;
  const C = 2 * Math.PI * R;
  return (
    <section className="goal-card" aria-labelledby="goal-h">
      <div className="goal-ring" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="64" height="64">
          <circle cx="32" cy="32" r={R} fill="none" stroke="var(--line)" strokeWidth="6" />
          <circle
            cx="32"
            cy="32"
            r={R}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - pct)}
            transform="rotate(-90 32 32)"
            style={{ transition: "stroke-dashoffset 600ms var(--ease-out)" }}
          />
        </svg>
        <span className="tnum">{goal ? Math.min(done, goal) : <Target size={20} />}</span>
      </div>
      <div className="min-w-0 flex-1">
        <h2 id="goal-h" className="font-display text-[1.75rem] leading-none">
          {t("goal.title")}
        </h2>
        <p className="mt-2 text-muted" aria-live="polite">
          {!goal ? t("goal.hint") : done >= goal ? t("goal.reached") : t("goal.progress", { done, goal })}
        </p>
        <div className="segmented segmented-sm mt-4" role="group" aria-label={t("goal.set")}>
          {GOALS.map((g) => (
            <button key={g} type="button" aria-pressed={goal === g} onClick={() => setGoal(g)}>
              {g === 0 ? t("goal.off") : t("goal.perDay", { count: g })}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
