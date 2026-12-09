import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { useFeed } from "../state/feed";
import { useFeatured } from "../lib/useFeatured";
import { withQuizzes } from "../lib/entries";
import { pictureOfDay } from "../lib/picture";
import { useQuizLevel } from "../lib/useQuizLevel";
import { isArticleTitle, isSensitiveArticle, pageToArticle, type Article } from "../lib/wiki";
import { useSettings } from "../state/settings";

export default function Feed() {
  const { t } = useTranslation();
  const {
    items,
    loading,
    failed,
    activeIndex,
    setActiveIndex,
    answers,
    recordAnswer,
    quizStreak,
    start,
    loadMore,
    retry,
    pruneTopic,
  } = useFeed();
  const { state } = useFeatured();
  const { safeFeed } = useSettings();
  const level = useQuizLevel();

  useEffect(() => start(), [start]);

  // One "on this day" plate per session, slotted ahead of the user so async loads never jump the viewport.
  const today = useMemo<Article | null>(() => {
    if (state.status !== "ready") return null;
    for (const ev of state.data.feed.onthisday ?? []) {
      const page = ev.pages?.find((p) => isArticleTitle(p.title) && p.thumbnail && (p.extract?.length ?? 0) > 120);
      if (!page) continue;
      const a = { ...pageToArticle(page, state.data.lang), source: { kind: "day" as const, year: ev.year } };
      if (safeFeed && isSensitiveArticle(a)) continue;
      return a;
    }
    return null;
  }, [state, safeFeed]);

  const picture = useMemo(() => (state.status === "ready" ? pictureOfDay(state.data.feed) : null), [state]);

  // Lock insertion slots strictly ahead of activeIndex once resolved so mid-scroll never shifts.
  const [todaySlot, setTodaySlot] = useState<number | null>(null);
  const [picSlot, setPicSlot] = useState<number | null>(null);

  if (today && todaySlot === null) {
    setTodaySlot(Math.max(4, activeIndex + 2));
  }
  if (picture && picSlot === null) {
    setPicSlot(Math.max(11, (todaySlot ?? 4) + 5, activeIndex + 3));
  }

  const entries = useMemo(
    () =>
      withQuizzes(
        items,
        today && todaySlot !== null ? [{ at: todaySlot, article: today }] : [],
        level,
        picture && picSlot !== null ? [{ at: picSlot, picture }] : []
      ),
    [items, today, todaySlot, level, picture, picSlot]
  );

  const onLess = useCallback(
    (a: Article) => {
      if (a.topic) pruneTopic(a.topic, a.id);
    },
    [pruneTopic]
  );

  return (
    <PlateFeed
      entries={entries}
      loading={loading}
      failed={failed}
      loadMore={loadMore}
      retry={retry}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      answers={answers}
      onQuizAnswer={recordAnswer}
      quizStreak={quizStreak}
      onLess={onLess}
      label={t("nav.home")}
      hint
    />
  );
}
