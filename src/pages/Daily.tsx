import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, Download, Share2, X } from "lucide-react";
import { PlateFeed } from "../components/PlateFeed";
import { fetchTopicBatch } from "../lib/discovery";
import { hash } from "../lib/hash";
import { makeDailyQuizzes } from "../lib/quiz";
import { submitDailyPulse, type DailyPercentile } from "../lib/pulse";
import { shareText } from "../lib/share";
import { dailyLink } from "../lib/links";
import { promptInstall, useCanInstall } from "../lib/useInstallPrompt";
import { TOPIC_IDS } from "../lib/topics";
import type { Entry } from "../lib/entries";
import { useFeatured } from "../lib/useFeatured";
import { useLang } from "../lib/useLang";
import {
  fetchRandomBatch,
  isArticleTitle,
  isSensitiveArticle,
  pageToArticle,
  preferredThumbWidth,
  resizeThumb,
  type Article,
  type FeedPage,
  type FeedResponse,
  type LangCode,
} from "../lib/wiki";
import { dayKey, markDaily, recordDailyScore, streakOf, useStats } from "../state/stats";
import { useSettings } from "../state/settings";
import { useToast } from "../state/toast";

const COUNT = 5;

/**
 * Deterministic selection of 5 daily articles from Wikipedia's daily featured
 * feed, seeded by YYYY-MM-DD so everyone in the same language gets the exact
 * same Today's Five ("Wordle for Wikipedia").
 */
function pickDeterministicDaily(feed: FeedResponse, lang: LangCode, today: string, safe: boolean): Article[] {
  const thumbW = preferredThumbWidth();
  const seen = new Set<string>();
  const out: Article[] = [];

  const toGood = (p: FeedPage, source: Article["source"]): Article | null => {
    const cleanTitle = p.title.replace(/_/g, " ");
    if (!isArticleTitle(cleanTitle)) return null;
    const a = pageToArticle(p, lang);
    if (seen.has(a.id) || a.extract.length < (lang === "ja" ? 50 : 90)) return null;
    if (safe && isSensitiveArticle(a)) return null;
    if (a.image) {
      const origW = p.originalimage?.width;
      const resized = origW && origW <= thumbW && p.originalimage?.source
        ? p.originalimage.source
        : resizeThumb(a.image.src, thumbW, origW ? origW - 1 : undefined);
      a.image = { ...a.image, src: resized, fallbackSrc: a.image.src };
    }
    seen.add(a.id);
    return { ...a, source };
  };

  // Slot 1: Today's featured article (when available).
  if (feed.tfa) {
    const tfa = toGood(feed.tfa, { kind: "day" });
    if (tfa) out.push(tfa);
  }

  // Slot 2: One deterministic "On this day" highlight with an image.
  const otdCandidates = (feed.onthisday ?? [])
    .flatMap((ev) => (ev.pages ?? []).map((p) => ({ p, year: ev.year })))
    .filter((x) => !!x.p.thumbnail)
    .sort((a, b) => hash(`${today}:${a.p.title}`) - hash(`${today}:${b.p.title}`));
  for (const item of otdCandidates) {
    const a = toGood(item.p, { kind: "day", year: item.year });
    if (a) {
      out.push(a);
      break;
    }
  }

  // Remaining slots: deterministic sample of today's most-read visual articles.
  const mostRead = (feed.mostread?.articles ?? [])
    .filter((p) => !!p.thumbnail)
    .sort((a, b) => hash(`${today}:mr:${a.title}`) - hash(`${today}:mr:${b.title}`));
  for (const p of mostRead) {
    if (out.length >= COUNT) break;
    const a = toGood(p, { kind: "day" });
    if (a) out.push(a);
  }

  // Extra fallback from remaining onthisday pages if mostread was sparse.
  for (const item of otdCandidates) {
    if (out.length >= COUNT) break;
    const a = toGood(item.p, { kind: "day", year: item.year });
    if (a) out.push(a);
  }

  return out.slice(0, COUNT);
}

/** Today's five: a shared daily 5-article edition + 3-question recap + Wordle-style share card. */
export default function Daily() {
  const lang = useLang();
  const today = dayKey();
  return <DailyInner key={`${lang}:${today}`} lang={lang} today={today} />;
}

function DailyInner({ lang, today }: { lang: LangCode; today: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state, retry: retryFeatured } = useFeatured();
  const { safeFeed } = useSettings();
  const stats = useStats();
  const toast = useToast();
  const canInstall = useCanInstall();

  const [articles, setArticles] = useState<Article[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizStreak, setQuizStreak] = useState(0);
  const [percentile, setPercentile] = useState<DailyPercentile | null>(null);
  const submittedPulse = useRef(false);

  const ready = state.status !== "loading";

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    (async () => {
      const base =
        state.status === "ready" ? pickDeterministicDaily(state.data.feed, state.data.lang, today, safeFeed) : [];
      if (base.length >= COUNT) {
        setArticles(base);
        return;
      }
      // Top up only if Wikipedia's daily feed lacked 5 articles for this edition.
      const wanted = COUNT - base.length;
      const dayTopic = TOPIC_IDS[hash(today) % TOPIC_IDS.length];
      const settled = await Promise.allSettled([
        fetchTopicBatch(lang, dayTopic, wanted + 2, ctrl.signal),
        fetchRandomBatch(lang, ctrl.signal, 12),
      ]);
      const pool = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      const seen = new Set(base.map((a) => a.id));
      const extras = pool.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, wanted);
      const combined = [...base, ...extras];
      if (combined.length === 0) throw new Error("empty");
      setArticles(combined);
    })().catch((e: Error) => {
      if (e.name !== "AbortError") setFailed(true);
    });
    return () => ctrl.abort();
  }, [ready, attempt, lang, today, safeFeed, state]);

  const dailyQuizzes = useMemo(
    () => (articles ? makeDailyQuizzes(articles, `${today}:${lang}`, 3) : []),
    [articles, today, lang]
  );

  const entries = useMemo<Entry[]>(() => {
    if (!articles) return [];
    return [
      ...articles.map((article) => ({ kind: "article" as const, key: article.id, article })),
      ...dailyQuizzes.map((quiz, i) => ({ kind: "quiz" as const, key: `dq:${today}:${i}`, quiz })),
      { kind: "end" as const, key: "end" },
    ];
  }, [articles, dailyQuizzes, today]);

  const onQuizAnswer = useCallback((key: string, choice: number, correct: number) => {
    setAnswers((prev) => {
      if (key in prev) return prev;
      setQuizStreak((s) => (choice === correct ? s + 1 : 0));
      return { ...prev, [key]: choice };
    });
  }, []);

  const quizResults = useMemo(() => {
    return dailyQuizzes.map((q, i) => {
      const k = `dq:${today}:${i}`;
      const ans = answers[k];
      return { answered: ans !== undefined, hit: ans === q.correct };
    });
  }, [dailyQuizzes, answers, today]);

  const answeredCount = quizResults.filter((r) => r.answered).length;
  const rightCount = quizResults.filter((r) => r.hit).length;
  const savedScore = stats.dailyScores?.[today];

  const atEnd = entries.length > 0 && activeIndex === entries.length - 1;
  useEffect(() => {
    if (!atEnd) return;
    markDaily(today);
    if (dailyQuizzes.length > 0 && answeredCount === dailyQuizzes.length) {
      const mask = quizResults.map((r) => (r.hit ? "1" : "0")).join("");
      recordDailyScore({ right: rightCount, total: dailyQuizzes.length, mask }, today);
      if (!submittedPulse.current) {
        submittedPulse.current = true;
        void submitDailyPulse(lang, today, rightCount, dailyQuizzes.length).then((p) => {
          if (p) setPercentile(p);
        });
      }
    }
  }, [atEnd, today, dailyQuizzes.length, answeredCount, rightCount, quizResults, lang]);

  const streak = streakOf(stats);

  const displayMask =
    answeredCount > 0
      ? quizResults.map((r) => (r.hit ? "1" : "0")).join("")
      : savedScore?.mask ?? "";
  const displayRight = answeredCount > 0 ? rightCount : savedScore?.right ?? 0;
  const displayTotal = answeredCount > 0 ? dailyQuizzes.length : savedScore?.total ?? 0;

  const shareResult = () => {
    const dateLabel = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }).format(new Date());
    const tiles = displayMask
      .split("")
      .map((c) => (c === "1" ? "🟧" : "⬜"))
      .join("");
    // Only a score that was actually earned goes in the share: no invented perfect result.
    const streakPart = streak > 1 ? ` · ${t("daily.streak", { count: streak })}` : "";
    const scoreLine = displayTotal > 0 ? `${tiles} ${displayRight}/${displayTotal}${streakPart}` : "";
    const text = [`Scroll · ${dateLabel}`, scoreLine, t("daily.sharePitch")].filter(Boolean).join("\n");
    void shareText(t("daily.title"), text, dailyLink(), t("daily.shared"), t("share.failed"), toast.show);
  };

  return (
    <PlateFeed
      entries={entries}
      loading={!articles && !failed}
      failed={failed}
      retry={() => {
        setFailed(false);
        setArticles(null);
        if (state.status === "error") retryFeatured();
        setAttempt((n) => n + 1);
      }}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      answers={answers}
      onQuizAnswer={onQuizAnswer}
      quizStreak={quizStreak}
      label={t("daily.title")}
      renderEnd={() => (
        <div className="end-plate">
          <h1 className="page-title">{t("daily.done")}</h1>
          <p className="mt-4 max-w-[40ch] text-lg text-ink-2">{t("daily.doneBody")}</p>
          {displayMask.length > 0 && (
            <>
              <div className="daily-tiles" aria-label={t("daily.scoreLabel", { right: displayRight, total: displayTotal })}>
                {displayMask.split("").map((c, idx) => (
                  <span key={idx} className="daily-tile" data-hit={c === "1"}>
                    {c === "1" ? <Check size={18} strokeWidth={3} /> : <X size={18} strokeWidth={2.5} />}
                  </span>
                ))}
              </div>
              <p className="mt-3 font-semibold text-ink-2 tnum">
                {t("daily.scoreLabel", { right: displayRight, total: displayTotal })}
              </p>
            </>
          )}
          {percentile && (
            <p className="mt-2 text-sm text-muted tnum">
              {t("daily.percentile", { pct: percentile.percentile, count: percentile.players })}
            </p>
          )}
          {streak > 0 && (
            <p className="mt-5 font-display text-[2.25rem] leading-none tnum">{t("daily.streak", { count: streak })}</p>
          )}
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary" onClick={shareResult}>
              <Share2 size={16} aria-hidden="true" /> {t("daily.share")}
            </button>
            <button type="button" className="btn" onClick={() => navigate("/")}>
              {t("daily.keepGoing")}
            </button>
            <Link to="/discover" className="btn">
              {t("daily.back")}
            </Link>
            {canInstall && (
              <button type="button" className="btn" onClick={() => void promptInstall()}>
                <Download size={16} aria-hidden="true" /> {t("more.install")}
              </button>
            )}
          </div>
        </div>
      )}
    />
  );
}
