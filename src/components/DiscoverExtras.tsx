import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronRight, Flame, Globe2, Shuffle, Target } from "lucide-react";
import { useProfile } from "../state/profile";
import { useLang } from "../lib/useLang";
import { dayKey, streakOf, todayReads, useStats } from "../state/stats";
import { GOALS, setGoal, useGoal } from "../state/goal";
import { Thumb } from "./Thumb";
import { pageLink } from "../lib/links";
import type { Interest } from "../lib/profile";

/** "Today's five" entry card, with the streak. */
export function DailyCard() {
  const { t } = useTranslation();
  const stats = useStats();
  const today = dayKey();
  const done = !!stats.daily[today];
  const score = stats.dailyScores?.[today];
  const streak = streakOf(stats);
  return (
    <Link to="/daily" className="daily-card">
      <span className="min-w-0">
        <span className="block font-display text-[2rem] leading-none">{t("daily.title")}</span>
        <span className="mt-2 block text-muted">
          {done
            ? score && score.total > 0
              ? `${t("daily.doneToday")} · ${t("daily.scoreLabel", { right: score.right, total: score.total })}`
              : t("daily.doneToday")
            : t("daily.hint")}
        </span>
      </span>
      <span className="flex flex-none items-center gap-3">
        {streak > 0 && (
          <span className="inline-flex items-center gap-1 font-semibold tnum" aria-label={t("daily.streak", { count: streak })}>
            <Flame size={18} aria-hidden="true" /> {streak}
          </span>
        )}
        {done ? <Check size={22} aria-hidden="true" /> : <ChevronRight size={22} aria-hidden="true" />}
      </span>
    </Link>
  );
}

/** Pages you follow, or, until you follow any, pages from what you have read. */
export function YourPages() {
  const { t } = useTranslation();
  const lang = useLang();
  const { profile } = useProfile();
  const mine = profile.following.filter((f) => f.lang === lang);
  const suggested = mine.length
    ? []
    : profile.interests.filter((i) => i.lang === lang).slice(0, 5);
  const list: Interest[] = mine.length ? mine : suggested;
  if (list.length === 0) return null;

  return (
    <section aria-labelledby="pages-h">
      <h2 id="pages-h" className="section-title">
        {mine.length ? t("pages.yours") : t("pages.suggested")}
      </h2>
      {!mine.length && <p className="mt-1 text-muted">{t("pages.suggestedHint")}</p>}
      <ul className="m-0 mt-5 grid list-none grid-cols-[minmax(0,1fr)] p-0 sm:grid-cols-2 sm:gap-x-8">
        {list.map((p) => (
          <li key={p.title} className="border-b border-line">
            <Link to={pageLink(p.lang, p.title)} className="row-open !py-3.5">
              <Thumb article={{ title: p.title, image: p.thumb ? { src: p.thumb, width: 84, height: 84 } : undefined }} size={56} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[1.375rem] leading-tight">{p.title}</span>
                {p.desc && <span className="block truncate text-sm text-muted">{p.desc}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Surprise me and Your world, side by side. */
export function Explore() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Link to="/surprise" className="daily-card">
        <span className="min-w-0">
          <span className="block font-display text-[2rem] leading-none">{t("surprise.title")}</span>
          <span className="mt-2 block text-muted">{t("surprise.hint")}</span>
        </span>
        <Shuffle size={22} aria-hidden="true" className="flex-none" />
      </Link>
      <Link to="/world" className="daily-card">
        <span className="min-w-0">
          <span className="block font-display text-[2rem] leading-none">{t("world.title")}</span>
          <span className="mt-2 block text-muted">{t("world.hint")}</span>
        </span>
        <Globe2 size={22} aria-hidden="true" className="flex-none" />
      </Link>
    </div>
  );
}

/** A gentle daily reading goal with a progress ring. */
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
