import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, Plus, BookOpen } from "lucide-react";
import { PlateFeed } from "../components/PlateFeed";
import { TopicGrid } from "../components/TopicGrid";
import { fetchLinkedBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { fetchSummary, isAllowedArticleTitle, isLang, resizeThumb, type Article, type LangCode } from "../lib/wiki";
import { useProfile } from "../state/profile";
import { useReader } from "../state/reader";
import NotFound from "./NotFound";

/** A Page is one subject laid out like a profile: who it is, then what it links to as a wall of tiles (or a feed). */
export default function PageView() {
  const [params] = useSearchParams();
  const raw = params.get("p") ?? "";
  const i = raw.indexOf(":");
  const lang = raw.slice(0, i);
  const title = raw.slice(i + 1).trim();
  if (i < 1 || !isLang(lang) || !isAllowedArticleTitle(title)) return <NotFound />;
  return <PageInner key={`${lang}:${title}`} lang={lang} title={title} />;
}

function PageInner({ lang, title }: { lang: LangCode; title: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { follow, unfollow, isFollowing } = useProfile();
  const { open: openReader } = useReader();
  const [scrolling, setScrolling] = useState(false);
  const level = useQuizLevel();
  const [hero, setHero] = useState<Article | null>(null);
  const [related, setRelated] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [heroAttempt, setHeroAttempt] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const seen = useRef(new Set<string>());
  const inflight = useRef(false);
  const ctrl = useRef(new AbortController());

  const fetchMore = useCallback(async () => {
    if (inflight.current || exhausted) return;
    inflight.current = true;
    setLoading(true);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const batch = await fetchLinkedBatch(lang, title, 14, ctrl.current.signal, {
          seen: seen.current,
          deepFallback: true,
        });
        const fresh = batch.filter((a) => !seen.current.has(a.id));
        fresh.forEach((a) => seen.current.add(a.id));
        if (fresh.length > 0) {
          setRelated((prev) => [...prev, ...fresh]);
          setFailed(false);
          return;
        }
      }
      setExhausted(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setFailed(true);
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [lang, title, exhausted]);

  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    inflight.current = false;
    seen.current = new Set();
    fetchSummary(lang, title, c.signal)
      .then(({ article }) => {
        seen.current.add(article.id);
        setHero(article);
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setFailed(true);
      });
    void fetchMore();
    return () => {
      c.abort();
      inflight.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, title, heroAttempt]);

  const entries = useMemo<Entry[]>(
    () => (hero ? [{ kind: "hero", key: `hero:${hero.id}`, article: hero }, ...withQuizzes(related, [], level)] : []),
    [hero, related, level]
  );

  const following = hero ? isFollowing(lang, hero.title) : false;
  const onBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"));

  const enterFeed = (index: number) => {
    setActiveIndex(index);
    setScrolling(true);
  };
  const retryAll = () => {
    setFailed(false);
    setExhausted(false);
    if (!hero) setHeroAttempt((n) => n + 1);
    else void fetchMore();
  };
  const toggleFollow = () => {
    if (!hero) return;
    if (following) unfollow(lang, hero.title);
    else follow({ lang, title: hero.title, thumb: hero.image?.src, desc: hero.description });
  };

  if (!scrolling) {
    return (
      <TopicGrid
        name={hero?.title ?? title}
        blurb={hero?.description}
        avatar={hero?.image ? resizeThumb(hero.image.src, 330) : undefined}
        label={t("pages.label", { title })}
        articles={related}
        loading={loading}
        failed={failed}
        loadMore={hero && !exhausted ? fetchMore : undefined}
        retry={retryAll}
        // The feed interleaves quiz cards, so find a tile's article by id rather than by position.
        onOpen={(i) =>
          enterFeed(Math.max(0, entries.findIndex((e) => e.kind === "article" && e.article.id === related[i].id)))
        }
        onScrollThrough={hero ? () => enterFeed(0) : undefined}
        onBack={onBack}
        empty={t("feed.errorBody")}
        actions={
          hero && (
            <>
              <button
                type="button"
                className="btn"
                aria-pressed={following}
                onClick={toggleFollow}
              >
                {following ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                {following ? t("pages.following") : t("pages.follow")}
              </button>
              <button type="button" className="btn" onClick={() => openReader({ lang, title: hero.title })}>
                <BookOpen size={16} aria-hidden="true" />
                {t("feed.read")}
              </button>
            </>
          )
        }
      />
    );
  }

  return (
    <PlateFeed
      entries={entries}
      loading={loading}
      failed={failed}
      loadMore={hero && !exhausted ? fetchMore : undefined}
      retry={retryAll}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      label={t("pages.label", { title })}
      hero={{
        following,
        onBack: () => setScrolling(false),
        related,
        stat: related.length ? t("pages.links", { count: related.length }) : undefined,
        onFollow: toggleFollow,
      }}
    />
  );
}
