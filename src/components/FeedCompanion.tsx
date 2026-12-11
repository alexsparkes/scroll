import { Link } from "react-router";
import { ArrowDown, ArrowUp, Check, ChevronRight, Flame, Globe2, Shuffle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dayKey, streakOf, todayReads, useStats } from "../state/stats";
import { useGoal } from "../state/goal";
import { Thumb } from "./Thumb";
import type { Entry } from "../lib/entries";

interface Props {
  entries: Entry[];
  activeIndex: number;
  onJump: (index: number) => void;
}

/**
 * Quiet desktop-only margin note (>= 1280px, hidden while the Reader is open).
 * Same language as the rest of Scroll: serif names, hairline-divided rows, shared pill buttons,
 * vermilion only for what is yours (streak, today's progress).
 */
export function FeedCompanion({ entries, activeIndex, onJump }: Props) {
  const { t } = useTranslation();
  const stats = useStats();
  const goal = useGoal();
  const today = dayKey();
  const dailyDone = !!stats.daily[today];
  const streak = streakOf(stats);
  const doneToday = todayReads(stats);
  const pct = goal ? Math.min(1, doneToday / goal) : 0;

  const upcoming: { index: number; title: string; desc?: string; image?: { src: string; width: number; height: number } }[] = [];
  for (let i = activeIndex + 1; i < entries.length && upcoming.length < 4; i++) {
    const e = entries[i];
    if (e.kind === "article") {
      upcoming.push({
        index: i,
        title: e.article.title,
        desc: e.article.description,
        image: e.article.image,
      });
    }
  }

  return (
    <aside className="feed-companion" aria-label={t("discover.title")}>
      <section className="companion-today">
        <Link to="/daily" className="companion-daily">
          <span className="companion-daily-text">
            <span className="companion-title">{t("daily.title")}</span>
            <span className="companion-sub">{dailyDone ? t("daily.doneToday") : t("daily.hint")}</span>
          </span>
          <span className="companion-daily-end">
            {streak > 0 && (
              <span className="companion-streak tnum">
                <Flame size={15} aria-hidden="true" />
                {streak}
              </span>
            )}
            {dailyDone ? <Check size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
          </span>
        </Link>

        {goal > 0 && (
          <Link to="/more#opt-reading" className="companion-goal">
            <span className="companion-goal-line">
              <span>{t("goal.title")}</span>
              <span className="tnum">
                {Math.min(doneToday, goal)} / {goal}
              </span>
            </span>
            <span className="companion-goal-track" aria-hidden="true">
              <span className="companion-goal-fill" style={{ width: `${Math.round(pct * 100)}%` }} />
            </span>
          </Link>
        )}

        <div className="companion-quick">
          <Link to="/surprise" className="btn">
            <Shuffle size={16} aria-hidden="true" />
            {t("surprise.title")}
          </Link>
          <Link to="/world" className="btn">
            <Globe2 size={16} aria-hidden="true" />
            {t("world.title")}
          </Link>
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="companion-next" aria-labelledby="companion-next-title">
          <h2 id="companion-next-title" className="companion-heading">
            {t("feed.next")}
          </h2>
          <ul className="companion-queue">
            {upcoming.map((item) => (
              <li key={`${item.index}-${item.title}`}>
                <button type="button" onClick={() => onJump(item.index)} className="companion-row">
                  <Thumb article={{ title: item.title, image: item.image }} size={52} />
                  <span className="companion-row-text">
                    <span className="companion-row-title">{item.title}</span>
                    {item.desc && <span className="companion-row-desc">{item.desc}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="companion-keys" aria-hidden="true">
        <span>
          <kbd aria-label="Arrow up"><ArrowUp size={12} strokeWidth={2.25} /></kbd>
          <kbd aria-label="Arrow down"><ArrowDown size={12} strokeWidth={2.25} /></kbd>
          {t("feed.next")}
        </span>
        <span>
          <kbd>O</kbd>
          {t("feed.read")}
        </span>
        <span>
          <kbd>S</kbd>
          {t("feed.save")}
        </span>
      </div>
    </aside>
  );
}
