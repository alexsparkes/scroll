import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { fetchTopicBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { useBatchFeed } from "../lib/useBatchFeed";
import { useLang } from "../lib/useLang";
import { isTopicId, type TopicId } from "../lib/topics";
import { topicImage, useTopicImages } from "../lib/useTopicImages";
import type { Article, LangCode } from "../lib/wiki";
import NotFound from "./NotFound";

/** A feed of one topic only: reached by tapping the topic chip on any plate. */
export default function TopicView() {
  const [params] = useSearchParams();
  const lang = useLang();
  const topic = params.get("t") ?? "";
  if (!isTopicId(topic)) return <NotFound />;
  return <TopicInner key={`${topic}:${lang}`} topic={topic} lang={lang} />;
}

function TopicInner({ topic, lang }: { topic: TopicId; lang: LangCode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const level = useQuizLevel();
  const img = topicImage(useTopicImages(), topic);
  const [activeIndex, setActiveIndex] = useState(0);
  const { articles, loading, failed, loadMore, retry } = useBatchFeed((signal) => fetchTopicBatch(lang, topic, 12, signal));

  const name = t(`topics.${topic}`);
  const entries = useMemo<Entry[]>(() => {
    if (articles.length === 0) return [];
    const hero: Article = {
      id: `topic:${topic}`,
      lang,
      title: name,
      extract: t(`topicBlurb.${topic}`),
      image: img ? { src: img, width: 640, height: 640 } : undefined,
      minutes: 0,
    };
    return [{ kind: "hero", key: `hero:${topic}`, article: hero }, ...withQuizzes(articles, [], level)];
  }, [articles, topic, name, lang, img, t, level]);

  const onBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"));

  return (
    <PlateFeed
      entries={entries}
      loading={loading}
      failed={failed}
      loadMore={entries.length ? loadMore : undefined}
      retry={retry}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      label={t("topic.label", { topic: name })}
      hero={{ following: false, onBack, onRead: false }}
    />
  );
}
