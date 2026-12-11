import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { TopicGrid } from "../components/TopicGrid";
import { fetchTopicBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { useBatchFeed } from "../lib/useBatchFeed";
import { useLang } from "../lib/useLang";
import { isTopicId, type TopicId } from "../lib/topics";
import { LEVELS, levelOf } from "../lib/topicLevel";
import { topicImage, useTopicImages } from "../lib/useTopicImages";
import type { Article, LangCode } from "../lib/wiki";
import { useProfile } from "../state/profile";
import { useReader } from "../state/reader";
import { useSaved } from "../state/saved";
import NotFound from "./NotFound";

/**
 * One topic, shown the way a profile shows its videos: every article at once as a wall of tiles.
 * Tapping a tile (or "Scroll through") drops into the full-screen feed at that article.
 */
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
  const { profile, setWeight } = useProfile();
  const { saved } = useSaved();
  const { open: openReader } = useReader();
  const [activeIndex, setActiveIndex] = useState(0);
  const [scrolling, setScrolling] = useState(false);
  const [tab, setTab] = useState<"all" | "saved">("all");
  const { articles, loading, failed, loadMore, retry } = useBatchFeed((signal) => fetchTopicBatch(lang, topic, 12, signal));

  const name = t(`topics.${topic}`);

  // Saved articles that came from this interest (only those saved since we started remembering where they came from).
  const savedHere = useMemo<Article[]>(
    () =>
      saved
        .filter((a) => a.topic === topic)
        .map((a) => ({
          id: a.id,
          lang: a.lang,
          title: a.title,
          extract: a.extract,
          description: a.description,
          image: a.image,
          minutes: 0,
          topic,
        })),
    [saved, topic]
  );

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

  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"));
  const enterFeed = (index: number) => {
    setActiveIndex(index);
    setScrolling(true);
  };
  // The feed interleaves quiz cards, so find a tile's article by id rather than by position.
  const openAt = (a: Article) => enterFeed(Math.max(0, entries.findIndex((e) => e.kind === "article" && e.article.id === a.id)));

  if (!scrolling) {
    const onSaved = tab === "saved";
    const current = levelOf(profile.weights[topic]);
    return (
      <TopicGrid
        name={name}
        blurb={t(`topicBlurb.${topic}`)}
        avatar={img}
        label={t("topic.label", { topic: name })}
        articles={onSaved ? savedHere : articles}
        loading={onSaved ? false : loading}
        failed={onSaved ? false : failed}
        loadMore={onSaved ? undefined : loadMore}
        retry={retry}
        onOpen={(i) => (onSaved ? openReader({ lang: savedHere[i].lang, title: savedHere[i].title }) : openAt(articles[i]))}
        onScrollThrough={onSaved ? undefined : () => enterFeed(0)}
        onBack={goBack}
        tabs={[
          { id: "all", label: t("topic.tabAll") },
          { id: "saved", label: t("nav.saved"), count: savedHere.length },
        ]}
        tab={tab}
        onTab={(id) => setTab(id as "all" | "saved")}
        empty={t("topic.savedEmpty", { topic: name })}
        actions={
          <div className="topic-level">
            <span id="topic-level-label" className="topic-level-label">
              {t("topic.inFeed")}
            </span>
            <div className="segmented segmented-sm" role="group" aria-labelledby="topic-level-label">
              {LEVELS.map((l) => (
                <button key={l.key} type="button" aria-pressed={current === l.key} onClick={() => setWeight(topic, l.weight)}>
                  {t(`mix.${l.key}`)}
                </button>
              ))}
            </div>
          </div>
        }
      />
    );
  }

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
      hero={{ following: false, onBack: () => setScrolling(false), onRead: false }}
    />
  );
}
