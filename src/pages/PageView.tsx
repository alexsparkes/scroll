import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { fetchLinkedBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { fetchSummary, isAllowedArticleTitle, isLang, type Article, type LangCode } from "../lib/wiki";
import { useProfile } from "../state/profile";
import NotFound from "./NotFound";

/** A Page is one subject opened as its own feed: the subject first, then what it links to. */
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

  return (
    <PlateFeed
      entries={entries}
      loading={loading}
      failed={failed}
      loadMore={hero && !exhausted ? fetchMore : undefined}
      retry={() => {
        setFailed(false);
        setExhausted(false);
        if (!hero) setHeroAttempt((n) => n + 1);
        else void fetchMore();
      }}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      label={t("pages.label", { title })}
      hero={{
        following,
        onBack,
        related,
        stat: related.length ? t("pages.links", { count: related.length }) : undefined,
        onFollow: () => {
          if (!hero) return;
          if (following) unfollow(lang, hero.title);
          else follow({ lang, title: hero.title, thumb: hero.image?.src, desc: hero.description });
        },
      }}
    />
  );
}
