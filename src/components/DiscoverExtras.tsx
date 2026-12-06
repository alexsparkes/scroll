import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronRight, Flame } from "lucide-react";
import { useProfile } from "../state/profile";
import { useLang } from "../lib/useLang";
import { dayKey, streakOf, useStats } from "../state/stats";
import { Thumb } from "./Thumb";
import { pageLink } from "../lib/links";
import type { Interest } from "../lib/profile";

/** "Today's five" entry card, with the streak. */
export function DailyCard() {
  const { t } = useTranslation();
  const stats = useStats();
  const done = !!stats.daily[dayKey()];
  const streak = streakOf(stats);
  return (
    <Link to="/daily" className="daily-card">
      <span className="min-w-0">
        <span className="block font-display text-[2rem] leading-none">{t("daily.title")}</span>
        <span className="mt-2 block text-muted">{done ? t("daily.doneToday") : t("daily.hint")}</span>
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
