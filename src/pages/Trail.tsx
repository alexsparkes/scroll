import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Play, Share2 } from "lucide-react";
import { loadSharedList } from "../lib/importList";
import { isAllowedArticleTitle, isLang, type Article } from "../lib/wiki";
import { shareText } from "../lib/share";
import { trailLink } from "../lib/links";
import { ArticleRow } from "../components/ArticleRow";
import { PlateFeed } from "../components/PlateFeed";
import { useToast } from "../state/toast";
import type { Entry } from "../lib/entries";
import NotFound from "./NotFound";

/** A shareable Wikipedia rabbit-hole chain (/trail?p=en:Octopus|en:Camouflage|en:Titanic). */
export default function Trail() {
  const [params] = useSearchParams();
  const refs = useMemo(() => {
    const raw = (params.get("p") ?? "").slice(0, 4096);
    return raw
      .split("|", 13)
      .filter((r) => {
        const i = r.indexOf(":");
        if (i < 1) return false;
        return isLang(r.slice(0, i)) && isAllowedArticleTitle(r.slice(i + 1).trim());
      })
      .slice(0, 12);
  }, [params]);

  if (refs.length === 0) return <NotFound />;
  return <TrailInner key={refs.join("|")} refs={refs} />;
}

function TrailInner({ refs }: { refs: string[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    loadSharedList(refs, "", ctrl.signal)
      .then((loaded) =>
        setArticles(
          loaded.map((s) => ({
            id: s.id,
            lang: s.lang,
            title: s.title,
            extract: s.extract,
            description: s.description,
            image: s.image,
            minutes: 0,
          }))
        )
      )
      .catch((e: Error) => {
        if (e.name !== "AbortError") setFailed(true);
      });
    return () => ctrl.abort();
  }, [refs]);

  if (playing && articles && articles.length > 0) {
    const entries: Entry[] = articles.map((article) => ({ kind: "article", key: article.id, article }));
    return (
      <PlateFeed
        entries={entries}
        loading={false}
        failed={false}
        retry={() => setPlaying(false)}
        activeIndex={activeIndex}
        setActiveIndex={setActiveIndex}
        label={t("trail.title")}
      />
    );
  }

  const share = () => {
    if (!articles || articles.length === 0) return;
    const chain = articles.map((a) => a.title).join(" → ");
    void shareText(
      t("trail.title"),
      t("trail.shareText", { chain }),
      trailLink(articles.map((a) => ({ lang: a.lang, title: a.title }))),
      t("trail.copied"),
      t("share.failed"),
      toast.show
    );
  };

  return (
    <div className="page page-narrow">
      <button
        type="button"
        className="mb-5 inline-flex min-h-10 items-center gap-2 font-semibold text-muted hover:text-ink"
        onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"))}
      >
        <ArrowLeft size={18} aria-hidden="true" /> {t("pages.back")}
      </button>

      <h1 className="page-title">{t("trail.title")}</h1>
      <p className="mt-3 text-lg text-muted tnum">{t("trail.steps", { count: refs.length })}</p>

      {articles && articles.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setActiveIndex(0);
              setPlaying(true);
            }}
          >
            <Play size={16} aria-hidden="true" /> {t("lists.playFeed")}
          </button>
          <button type="button" className="btn" onClick={share}>
            <Share2 size={16} aria-hidden="true" /> {t("feed.share")}
          </button>
        </div>
      )}

      {!articles && !failed && (
        <div className="mt-8 grid gap-5" role="status" aria-label={t("a11y.loading")}>
          {Array.from({ length: Math.min(4, refs.length) }, (_, i) => (
            <div key={i} className="skeleton h-20 w-full" />
          ))}
        </div>
      )}

      {failed && (
        <div className="mt-8 grid gap-4">
          <p className="text-muted">{t("search.error")}</p>
          <Link to="/" className="btn btn-primary w-fit">
            {t("notFound.cta")}
          </Link>
        </div>
      )}

      {articles && articles.length > 0 && (
        <ol className="m-0 mt-8 list-none p-0">
          {articles.map((a, i) => (
            <ArticleRow
              key={a.id}
              article={a}
              lead={
                <span className="w-8 flex-none pt-1 text-center font-display text-[1.75rem] leading-none text-accent-ink tnum">
                  {i + 1}
                </span>
              }
            />
          ))}
        </ol>
      )}
    </div>
  );
}
