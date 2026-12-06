import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { useFeed } from "../state/feed";
import { useFeatured } from "../lib/useFeatured";
import { withQuizzes } from "../lib/entries";
import { pictureOfDay } from "../lib/picture";
import { useQuizLevel } from "../lib/useQuizLevel";
import { isArticleTitle, pageToArticle, type Article } from "../lib/wiki";

export default function Feed() {
  const { t } = useTranslation();
  const { items, loading, failed, activeIndex, setActiveIndex, start, loadMore, retry } = useFeed();
  const { state } = useFeatured();
  const level = useQuizLevel();

  useEffect(() => start(), [start]);

  // One "on this day" plate per session, slotted in early so it is seen.
  const today = useMemo<Article | null>(() => {
    if (state.status !== "ready") return null;
    for (const ev of state.data.feed.onthisday ?? []) {
      const page = ev.pages?.find((p) => isArticleTitle(p.title) && p.thumbnail && (p.extract?.length ?? 0) > 120);
      if (page) return { ...pageToArticle(page, state.data.lang), source: { kind: "day" as const, year: ev.year } };
    }
    return null;
  }, [state]);

  const picture = useMemo(() => (state.status === "ready" ? pictureOfDay(state.data.feed) : null), [state]);

  const entries = useMemo(
    () =>
      withQuizzes(items, today ? [{ at: 4, article: today }] : [], level, picture ? [{ at: 11, picture }] : []),
    [items, today, level, picture]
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
      label={t("nav.home")}
      hint
    />
  );
}
