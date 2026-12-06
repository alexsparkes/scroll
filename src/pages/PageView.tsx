import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { PlateFeed } from "../components/PlateFeed";
import { fetchLinkedBatch } from "../lib/discovery";
import { useQuizLevel } from "../lib/useQuizLevel";
import { withQuizzes, type Entry } from "../lib/entries";
import { fetchSummary, isLang, type Article, type LangCode } from "../lib/wiki";
import { useProfile } from "../state/profile";
import NotFound from "./NotFound";

/** A Page is one subject opened as its own feed: the subject first, then what it links to. */
export default function PageView() {
  const [params] = useSearchParams();
  const raw = params.get("p") ?? "";
  const i = raw.indexOf(":");
  const lang = raw.slice(0, i);
  const title = raw.slice(i + 1);
  if (i < 1 || !title || !isLang(lang)) return <NotFound />;
  return <PageInner key={raw} lang={lang} title={title} />;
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
  const [activeIndex, setActiveIndex] = useState(0);
  const seen = useRef(new Set<string>());
  const inflight = useRef(false);
  const ctrl = useRef(new AbortController());

  const fetchMore = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const batch = await fetchLinkedBatch(lang, title, 14, ctrl.current.signal);
        const fresh = batch.filter((a) => !seen.current.has(a.id));
        fresh.forEach((a) => seen.current.add(a.id));
        if (fresh.length > 0) {
          setRelated((prev) => [...prev, ...fresh]);
          setFailed(false);
          return;
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setFailed(true);
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [lang, title]);

  useEffect(() => {
    // A fresh controller per run: StrictMode mounts, cleans up and mounts again.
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
  }, [lang, title, fetchMore]);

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
      failed={failed && entries.length === 0}
      loadMore={hero ? fetchMore : undefined}
      retry={() => {
        setFailed(false);
        void fetchMore();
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
