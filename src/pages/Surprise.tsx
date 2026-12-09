import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { fetchSurpriseBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { useBatchFeed } from "../lib/useBatchFeed";
import { useLang } from "../lib/useLang";
import { useProfile } from "../state/profile";
import type { Article, LangCode } from "../lib/wiki";

/** Surprise me: a feed drawn from what you like least, so you don't live in a bubble. */
export default function Surprise() {
  const lang = useLang();
  return <SurpriseInner key={lang} lang={lang} />;
}

function SurpriseInner({ lang }: { lang: LangCode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const level = useQuizLevel();
  const { profile } = useProfile();
  const [activeIndex, setActiveIndex] = useState(0);
  const { articles, loading, failed, loadMore, retry } = useBatchFeed((signal) => fetchSurpriseBatch(lang, profile, signal));

  const entries = useMemo<Entry[]>(() => {
    if (articles.length === 0) return [];
    const hero: Article = {
      id: "surprise",
      lang,
      title: t("surprise.title"),
      extract: t("surprise.hint"),
      minutes: 0,
    };
    return [{ kind: "hero", key: "hero:surprise", article: hero }, ...withQuizzes(articles, [], level)];
  }, [articles, lang, t, level]);

  const onBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/discover"));

  return (
    <PlateFeed
      entries={entries}
      loading={loading}
      failed={failed}
      loadMore={entries.length ? loadMore : undefined}
      retry={retry}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      label={t("surprise.label")}
      hero={{ following: false, onBack, onRead: false }}
    />
  );
}
