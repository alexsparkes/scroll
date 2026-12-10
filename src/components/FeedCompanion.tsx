import { Link } from "react-router";
import { Check, ChevronRight, Flame, Globe2, Shuffle, Target } from "lucide-react";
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
 * Quiet desktop-only companion panel (>= 1280px, hidden when Reader is open).
 * Makes use of wide-screen space with Today's Five, daily reading goal,
 * clickable "Up next" queue, and keyboard shortcuts.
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
      <div className="companion-card">
        <Link to="/daily" className="companion-daily">
          <div className="min-w-0">
            <span className="block text-xs font-bold tracking-wider text-accent-ink uppercase">
              {t("daily.title")}
            </span>
            <span className="mt-1 block text-sm text-muted">
              {dailyDone ? t("daily.doneToday") : t("daily.hint")}
            </span>
          </div>
          <span className="flex flex-none items-center gap-2 text-ink">
            {streak > 0 && (
              <span className="inline-flex items-center gap-1 text-sm font-semibold tnum">
                <Flame size={15} className="text-accent" aria-hidden="true" />
                {streak}
              </span>
            )}
            {dailyDone ? <Check size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
          </span>
        </Link>

        <div className="companion-quick">
          <Link to="/surprise" className="companion-pill">
            <Shuffle size={14} aria-hidden="true" />
            <span>{t("surprise.title")}</span>
          </Link>
          <Link to="/world" className="companion-pill">
            <Globe2 size={14} aria-hidden="true" />
            <span>{t("world.title")}</span>
          </Link>
        </div>
      </div>

      {goal > 0 && (
        <Link to="/more#opt-reading" className="companion-card companion-goal">
          <Target size={18} className="flex-none text-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2 text-xs font-semibold">
              <span>{t("goal.title")}</span>
              <span className="text-muted tnum">
                {Math.min(doneToday, goal)} / {goal}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-raised">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${Math.round(pct * 100)}%` }}
              />
            </div>
          </div>
        </Link>
      )}

      {upcoming.length > 0 && (
        <div className="companion-card">
          <p className="mb-3 text-xs font-bold tracking-wider text-muted uppercase">
            {t("feed.next")}
          </p>
          <ul className="m-0 grid list-none gap-1 p-0">
            {upcoming.map((item) => (
              <li key={`${item.index}-${item.title}`}>
                <button
                  type="button"
                  onClick={() => onJump(item.index)}
                  className="companion-up-row"
                >
                  <Thumb article={{ title: item.title, image: item.image }} size={40} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate font-display text-[1.0625rem] leading-tight text-ink">
                      {item.title}
                    </span>
                    {item.desc && (
                      <span className="mt-0.5 block truncate text-xs text-muted">{item.desc}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="companion-keys" aria-hidden="true">
        <span><kbd>J</kbd>/<kbd>K</kbd> {t("feed.next")}</span>
        <span><kbd>O</kbd> {t("feed.read")}</span>
        <span><kbd>S</kbd> {t("feed.save")}</span>
      </div>
    </aside>
  );
}
