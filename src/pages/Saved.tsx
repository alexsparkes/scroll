import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Bookmark, Check, Trash2 } from "lucide-react";
import { useSaved, type SavedArticle } from "../state/saved";
import { useToast } from "../state/toast";
import { ArticleRow } from "../components/ArticleRow";
import type { Article } from "../lib/wiki";

type Filter = "unread" | "all" | "read";
const FILTERS: Filter[] = ["unread", "all", "read"];

const toArticle = (s: SavedArticle): Article => ({
  id: s.id,
  lang: s.lang,
  title: s.title,
  extract: s.extract,
  description: s.description,
  image: s.image,
  minutes: 0,
});

export default function Saved() {
  const { t } = useTranslation();
  const { saved, toggleRead, remove, restore } = useSaved();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("unread");

  const visible = useMemo(
    () =>
      saved.filter((a) => (filter === "all" ? true : filter === "read" ? a.read : !a.read)),
    [saved, filter]
  );

  const empty =
    saved.length === 0
      ? { title: t("saved.emptyTitle"), body: t("saved.emptyBody"), cta: true }
      : filter === "unread"
        ? { title: t("saved.emptyUnreadTitle"), body: t("saved.emptyUnreadBody"), cta: false }
        : { title: t("saved.emptyReadTitle"), body: t("saved.emptyReadBody"), cta: false };

  return (
    <div className="page">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <h1 className="page-title">{t("saved.title")}</h1>
          <p className="mt-3 text-lg text-muted tnum">{t("saved.count", { count: saved.length })}</p>
        </div>
        {saved.length > 0 && (
          <div className="segmented" role="group" aria-label={t("saved.filterLabel")}>
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {t(`saved.${f}`)}
              </button>
            ))}
          </div>
        )}
      </header>

      {visible.length === 0 ? (
        <div className="grid max-w-md justify-items-start gap-4 py-10 lg:py-16">
          <Bookmark size={34} className="text-muted" strokeWidth={1.6} />
          <h2 className="section-title !text-[2.5rem]">{empty.title}</h2>
          <p className="text-muted">{empty.body}</p>
          {empty.cta && (
            <Link to="/" className="btn btn-primary mt-2">
              {t("saved.emptyCta")}
            </Link>
          )}
        </div>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-x-14 p-0 lg:grid-cols-2">
          {visible.map((s) => (
            <ArticleRow
              key={s.id}
              article={toArticle(s)}
              actions={
                <div className="flex flex-none flex-col gap-1 self-start">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-pressed={s.read}
                    aria-label={s.read ? t("saved.markUnread") : t("saved.markRead")}
                    title={s.read ? t("saved.markUnread") : t("saved.markRead")}
                    onClick={() => toggleRead(s.id)}
                  >
                    <Check size={22} className={s.read ? "text-accent-ink" : undefined} strokeWidth={s.read ? 2.8 : 2} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t("saved.remove")}
                    title={t("saved.remove")}
                    onClick={() => {
                      remove(s.id);
                      toast.show(t("saved.removed", { title: s.title }), {
                        label: t("saved.undo"),
                        run: () => restore(s),
                      });
                    }}
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}
