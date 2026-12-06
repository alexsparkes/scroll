import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { fetchTopicBatch } from "../lib/discovery";
import { sampleTopics } from "../lib/profile";
import type { Entry } from "../lib/entries";
import { useFeatured } from "../lib/useFeatured";
import { useLang } from "../lib/useLang";
import { fetchRandomBatch, pageToArticle, type Article } from "../lib/wiki";
import { useProfile } from "../state/profile";
import { markDaily, streakOf, useStats } from "../state/stats";

const COUNT = 5;

/** Today's five: a short, finite session with a proper ending. */
export default function Daily() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useLang();
  const { profile } = useProfile();
  const { state } = useFeatured();
  const stats = useStats();
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const ready = state.status !== "loading";
  const featuredArticle = state.status === "ready" && state.data.feed.tfa ? pageToArticle(state.data.feed.tfa, state.data.lang) : null;

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    (async () => {
      const wanted = featuredArticle ? COUNT - 1 : COUNT;
      const jobs: Promise<Article[]>[] = [];
      if (profile.decided && profile.mode !== "random") {
        const picked = [...new Set(sampleTopics(profile.weights, wanted * 2))].slice(0, wanted);
        for (const topic of picked) jobs.push(fetchTopicBatch(lang, topic, 1, ctrl.signal));
      }
      jobs.push(fetchRandomBatch(lang, ctrl.signal, 12));
      const settled = await Promise.allSettled(jobs);
      const pool = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      const seen = new Set(featuredArticle ? [featuredArticle.id] : []);
      const picks = pool.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, wanted);
      if (picks.length === 0 && !featuredArticle) throw new Error("empty");
      setArticles([...(featuredArticle ? [{ ...featuredArticle, source: { kind: "day" as const } }] : []), ...picks]);
    })().catch((e: Error) => {
      if (e.name !== "AbortError") setFailed(true);
    });
    return () => ctrl.abort();
    // The five are chosen once per visit (and per retry).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, attempt, lang]);

  const entries = useMemo<Entry[]>(
    () =>
      articles
        ? [
            ...articles.map((article) => ({ kind: "article" as const, key: article.id, article })),
            { kind: "end" as const, key: "end" },
          ]
        : [],
    [articles]
  );

  const atEnd = entries.length > 0 && activeIndex === entries.length - 1;
  useEffect(() => {
    if (atEnd) markDaily();
  }, [atEnd]);

  const streak = streakOf(stats);

  return (
    <PlateFeed
      entries={entries}
      loading={!articles && !failed}
      failed={failed}
      retry={() => {
        setFailed(false);
        setArticles(null);
        setAttempt((n) => n + 1);
      }}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      label={t("daily.title")}
      renderEnd={() => (
        <div className="end-plate">
          <h1 className="page-title">{t("daily.done")}</h1>
          <p className="mt-4 max-w-[40ch] text-lg text-ink-2">{t("daily.doneBody")}</p>
          {streak > 0 && (
            <p className="mt-6 font-display text-[2.5rem] leading-none tnum">{t("daily.streak", { count: streak })}</p>
          )}
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary" onClick={() => navigate("/")}>
              {t("daily.keepGoing")}
            </button>
            <Link to="/discover" className="btn">
              {t("daily.back")}
            </Link>
          </div>
        </div>
      )}
    />
  );
}
