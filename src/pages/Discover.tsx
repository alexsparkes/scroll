import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Globe2, Shuffle, WifiOff } from "lucide-react";
import { useFeatured } from "../lib/useFeatured";
import { useLang } from "../lib/useLang";
import {
  pageToArticle,
  resizeThumb,
  stripTags,
  visibleMostRead,
  type Article,
  type FeedPage,
  type FeedResponse,
  type LangCode,
} from "../lib/wiki";
import { useReader } from "../state/reader";
import { useSettings } from "../state/settings";
import { Thumb } from "../components/Thumb";
import { DailyCard, GoalDrawer, GoalPill, TopicStrip, YourPages } from "../components/DiscoverExtras";

function collectDailyPreviews(feed: FeedResponse | null, lang: LangCode, safe: boolean): string[] {
  if (!feed) return [];
  const seen = new Set<string>();
  const add = (src?: string) => {
    if (src && !seen.has(src)) seen.add(src);
  };

  add(feed.tfa?.thumbnail?.source);

  for (const page of visibleMostRead(feed.mostread?.articles ?? [], lang, safe, 20)) {
    if (seen.size >= 3) break;
    add(page.thumbnail?.source);
  }

  for (const ev of feed.onthisday ?? []) {
    if (seen.size >= 3) break;
    for (const page of ev.pages ?? []) {
      if (seen.size >= 3) break;
      add(page.thumbnail?.source);
    }
  }

  return Array.from(seen).slice(0, 3);
}

export default function Discover() {
  const { t } = useTranslation();
  const lang = useLang();
  const { state, retry } = useFeatured();
  const [goalOpen, setGoalOpen] = useState(false);

  const today = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, { weekday: "long", month: "long", day: "numeric" }).format(new Date()),
    [lang]
  );

  const feed = state.status === "ready" ? state.data.feed : null;
  const { safeFeed } = useSettings();
  const dailyPreviews = useMemo(() => collectDailyPreviews(feed, lang, safeFeed), [feed, lang, safeFeed]);

  return (
    <div className="page">
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">{t("discover.title")}</h1>
          <p className="mt-2 text-base text-muted first-letter:uppercase">{today}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/surprise" className="btn !min-h-10 !gap-2 !px-3.5 text-sm">
            <Shuffle size={16} aria-hidden="true" />
            <span>{t("surprise.title")}</span>
          </Link>
          <Link to="/world" className="btn !min-h-10 !gap-2 !px-3.5 text-sm">
            <Globe2 size={16} aria-hidden="true" />
            <span>{t("world.title")}</span>
          </Link>
          <GoalPill
            open={goalOpen}
            onToggle={() => setGoalOpen((v) => !v)}
            controlsId="discover-goal-drawer"
          />
        </div>
      </header>

      {goalOpen && (
        <div className="mb-8">
          <GoalDrawer id="discover-goal-drawer" onClose={() => setGoalOpen(false)} />
        </div>
      )}

      <div className="mb-10">
        <DailyCard previews={dailyPreviews} />
      </div>

      {state.status === "loading" && <DiscoverSkeleton label={t("a11y.loading")} />}

      {state.status === "error" && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-14">
          <div className="grid max-w-md gap-4 py-6">
            <WifiOff size={32} className="text-muted" />
            <h2 className="section-title">{t("discover.errorTitle")}</h2>
            <p className="text-muted">{t("discover.errorBody")}</p>
            <div>
              <button type="button" className="btn btn-primary" onClick={retry}>
                {t("discover.retry")}
              </button>
            </div>
          </div>
          <TopicStrip />
          <YourPages />
        </div>
      )}

      {state.status === "ready" && <DiscoverBody {...state.data} />}
    </div>
  );
}

function DiscoverBody({
  feed,
  lang,
  usedFallback,
}: {
  feed: FeedResponse;
  lang: LangCode;
  usedFallback: boolean;
}) {
  const { t } = useTranslation();
  const { open } = useReader();
  const nf = useMemo(() => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }), [lang]);

  const featured = feed.tfa ? pageToArticle(feed.tfa, lang) : null;
  const { safeFeed } = useSettings();
  const mostRead = useMemo(
    () => visibleMostRead(feed.mostread?.articles ?? [], lang, safeFeed, 10),
    [feed, lang, safeFeed]
  );
  const events = (feed.onthisday ?? []).filter((e) => e.pages?.length).slice(0, 6);
  const picture = feed.image;
  const pictureRaw = picture?.thumbnail?.source;
  const pictureSrc = pictureRaw ? resizeThumb(pictureRaw, 960, picture?.image?.width) : undefined;
  const pictureDesc = picture?.description?.text ? stripTags(picture.description.text).trim() : "";
  const pictureArtist = picture?.artist?.text ? stripTags(picture.artist.text).trim() : "";

  const openPage = (p: FeedPage) => {
    const a = pageToArticle(p, lang);
    open({ lang: a.lang, title: a.title });
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-16">
      {usedFallback && (
        <p className="max-w-[60ch] rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-2">
          {t("discover.fallbackNote")}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
        {featured && (
          <section aria-labelledby="featured-h">
            <h2 id="featured-h" className="mb-4 text-xs font-bold uppercase tracking-[0.09em] text-accent-ink">
              {t("discover.featured")}
            </h2>
            <button
              type="button"
              className="group block w-full text-left"
              onClick={() => open({ lang: featured.lang, title: featured.title })}
            >
              {featured.image && (
                <span className="mb-5 block overflow-hidden rounded-[22px] bg-raised">
                  <img
                    src={resizeThumb(featured.image.src, 960)}
                    alt=""
                    crossOrigin="anonymous"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (featured.image && img.src !== featured.image.src) img.src = featured.image.src;
                      else img.style.display = "none";
                    }}
                    className="aspect-[4/3] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025] motion-reduce:transition-none"
                    fetchPriority="high"
                  />
                </span>
              )}
              <span className="block font-display text-[2.5rem] leading-[1.02] tracking-tight text-balance lg:text-[3.25rem]">
                {featured.title}
              </span>
              {featured.description && (
                <span className="mt-2 block text-base text-muted lg:text-lg">{featured.description}</span>
              )}
              {featured.extract && (
                <span className="mt-3.5 line-clamp-4 block max-w-[62ch] font-text text-[1.125rem] leading-relaxed text-ink-2">
                  {featured.extract}
                </span>
              )}
              <span className="btn btn-primary mt-5">
                {t("discover.readArticle")}
                <ArrowUpRight size={18} />
              </span>
            </button>
          </section>
        )}

        {mostRead.length > 0 && (
          <section aria-labelledby="mostread-h">
            <h2 id="mostread-h" className="section-title">
              {t("discover.mostRead")}
            </h2>
            <p className="mt-1 mb-3 text-sm text-muted">{t("discover.mostReadHint")}</p>
            <ol className="m-0 list-none p-0">
              {mostRead.map((p, i) => {
                const a = pageToArticle(p, lang);
                return (
                  <li key={p.title} className="border-b border-line">
                    <button
                      type="button"
                      className="row-open w-full !items-center !gap-3.5 !py-3"
                      onClick={() => openPage(p)}
                    >
                      <span className="w-8 flex-none text-center font-display text-[1.75rem] leading-none text-muted tnum">
                        {i + 1}
                      </span>
                      <Thumb article={a} size={48} />
                      <span className="min-w-0 flex-1">
                        <span className="row-name block truncate font-display text-[1.3125rem] leading-tight">{a.title}</span>
                        <span className="block truncate text-sm text-muted">
                          {a.description ?? ""}
                          {p.views ? (a.description ? " · " : "") + t("discover.views", { value: nf.format(p.views) }) : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>

      <TopicStrip />

      <YourPages />

      {events.length > 0 && (
        <section aria-labelledby="otd-h">
          <h2 id="otd-h" className="section-title mb-6">
            {t("discover.onThisDay")}
          </h2>
          <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-x-14 p-0 lg:grid-cols-2">
            {events.map((e, i) => {
              const page = e.pages[0];
              return (
                <li key={i} className="border-t border-line">
                  <button type="button" className="row-open row-card w-full" onClick={() => openPage(page)}>
                    <span className="w-[4.5rem] flex-none font-display text-[2rem] leading-none text-accent-ink tnum">
                      {e.year ?? ""}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-text text-[1.0625rem] leading-snug text-ink-2">{e.text}</span>
                      <span className="row-name mt-1 block text-sm font-semibold text-muted">{pageToArticle(page, lang).title}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {picture && pictureSrc && (
        <section aria-labelledby="potd-h">
          <h2 id="potd-h" className="section-title mb-6">
            {t("discover.picture")}
          </h2>
          <figure className="m-0 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-end lg:gap-10">
            <img
              src={pictureSrc}
              alt={pictureDesc || picture.title}
              loading="lazy"
              crossOrigin="anonymous"
              onError={(e) => {
                const img = e.currentTarget;
                if (pictureRaw && img.src !== pictureRaw) img.src = pictureRaw;
                else img.style.display = "none";
              }}
              className="max-h-[70dvh] w-full rounded-[22px] bg-raised object-cover"
            />
            <figcaption className="max-w-[42ch] text-[0.9375rem] leading-relaxed text-muted">
              {pictureDesc}
              {pictureArtist && <span className="mt-2 block text-ink-2">{pictureArtist}</span>}
            </figcaption>
          </figure>
        </section>
      )}
    </div>
  );
}

function DiscoverSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[7fr_5fr] lg:gap-12">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="skeleton aspect-[4/3] w-full !rounded-[22px]" />
        <div className="skeleton h-12 w-3/4" />
        <div className="skeleton h-4 w-full" />
        <div className="skeleton h-4 w-5/6" />
      </div>
      <div className="grid content-start gap-4">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="skeleton h-14 w-full" />
        ))}
      </div>
    </div>
  );
}

export type { Article };
