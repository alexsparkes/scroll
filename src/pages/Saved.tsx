import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { Bookmark, Check, FolderPlus, Share2, Trash2, X } from "lucide-react";
import { useSaved, type SavedArticle } from "../state/saved";
import { useToast } from "../state/toast";
import { ArticleRow } from "../components/ArticleRow";
import { isLang, type Article } from "../lib/wiki";
import { listLink } from "../lib/links";
import { loadSharedList } from "../lib/importList";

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
  const { saved, toggleRead, remove, restore, lists, addList, deleteList, setList } = useSaved();
  const [params, setParams] = useSearchParams();
  const [list, setListFilter] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [importing, setImporting] = useState(false);
  const sharedName = params.get("list");
  const sharedRefs = (params.get("items") ?? "").split("|").filter((r) => isLang(r.split(":")[0]) && r.includes(":")).slice(0, 30);
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("unread");

  const visible = useMemo(
    () =>
      saved
        .filter((a) => (list === null ? true : a.list === list))
        .filter((a) => (filter === "all" ? true : filter === "read" ? a.read : !a.read)),
    [saved, filter, list]
  );

  const movingItem = saved.find((a) => a.id === moving);

  const importShared = async () => {
    if (!sharedName) return;
    setImporting(true);
    (await loadSharedList(sharedRefs, sharedName)).forEach(restore);
    addList(sharedName);
    setImporting(false);
    setListFilter(sharedName);
    setFilter("all");
    setParams({}, { replace: true });
    toast.show(t("lists.imported", { name: sharedName }));
  };

  const shareList = async () => {
    if (!list) return;
    const url = listLink(list, saved.filter((a) => a.list === list).map((a) => `${a.lang}:${a.title}`));
    try {
      if (typeof navigator.share === "function") await navigator.share({ title: list, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.show(t("lists.copied"));
      }
    } catch {
      /* cancelled */
    }
  };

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

      {sharedName && sharedRefs.length > 0 && (
        <div className="invite mb-8" role="region" aria-label={t("lists.inviteTitle", { name: sharedName })}>
          <p className="font-display text-[1.75rem] leading-tight">{t("lists.inviteTitle", { name: sharedName })}</p>
          <p className="mt-1 text-muted">{t("lists.inviteBody", { count: sharedRefs.length })}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={importing} onClick={() => void importShared()}>
              {t("lists.inviteSave")}
            </button>
            <button type="button" className="btn" onClick={() => setParams({}, { replace: true })}>
              {t("invite.no")}
            </button>
          </div>
        </div>
      )}

      {saved.length > 0 && (
        <div className="mb-8">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("lists.label")}>
            <button type="button" className="chip" aria-pressed={list === null} onClick={() => setListFilter(null)}>
              {t("lists.all")}
            </button>
            {lists.map((l) => (
              <button key={l} type="button" className="chip" aria-pressed={list === l} onClick={() => setListFilter(l)}>
                {l}
              </button>
            ))}
          </div>
          {list && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn !min-h-10" onClick={() => void shareList()}>
                <Share2 size={16} aria-hidden="true" /> {t("lists.share")}
              </button>
              <button
                type="button"
                className="btn !min-h-10"
                onClick={() => {
                  deleteList(list);
                  setListFilter(null);
                }}
              >
                <Trash2 size={16} aria-hidden="true" /> {t("lists.delete")}
              </button>
            </div>
          )}
        </div>
      )}

      {movingItem && (
        <div className="invite mb-8" role="region" aria-label={t("lists.moveTo", { title: movingItem.title })}>
          <div className="flex items-start justify-between gap-3">
            <p className="font-display text-[1.5rem] leading-tight">{t("lists.moveTo", { title: movingItem.title })}</p>
            <button type="button" className="icon-btn !-mt-2 !-mr-2" aria-label={t("lists.close")} onClick={() => setMoving(null)}>
              <X size={20} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="chip" aria-pressed={!movingItem.list} onClick={() => setList(movingItem.id, undefined)}>
              {t("lists.none")}
            </button>
            {lists.map((l) => (
              <button key={l} type="button" className="chip" aria-pressed={movingItem.list === l} onClick={() => setList(movingItem.id, l)}>
                {l}
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = newName.trim();
              if (!n) return;
              addList(n);
              setList(movingItem.id, n.slice(0, 40));
              setNewName("");
            }}
          >
            <input
              className="field min-w-0 flex-1"
              value={newName}
              maxLength={40}
              placeholder={t("lists.newPlaceholder")}
              aria-label={t("lists.newPlaceholder")}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!newName.trim()}>
              {t("lists.add")}
            </button>
          </form>
        </div>
      )}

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
                    aria-label={t("lists.moveTo", { title: s.title })}
                    title={t("lists.move")}
                    onClick={() => setMoving(s.id)}
                  >
                    <FolderPlus size={20} className={s.list ? "text-accent-ink" : undefined} />
                  </button>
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
