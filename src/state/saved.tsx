import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { articleId, isLang, type Article, type LangCode, type WikiImage } from "../lib/wiki";
import { storage } from "../lib/storage";

export interface SavedArticle {
  id: string;
  lang: LangCode;
  title: string;
  extract: string;
  description?: string;
  image?: WikiImage;
  savedAt: number;
  read: boolean;
  /** Name of the collection it belongs to, if any. */
  list?: string;
  /** Interest it came from, when known (powers the Saved tab on topic pages). */
  topic?: string;
}

const KEY = "scroll.saved.v2";
const LEGACY_KEY = "savedArticles";
const LISTS_KEY = "scroll.lists.v1";
const MAX_SAVED = 1000;
const MAX_LISTS = 100;

type LegacySaved = {
  title?: string;
  extract?: string;
  thumbnail?: { source: string; width: number; height: number };
  read?: boolean;
};

/** v1 stored whole article HTML in localStorage and had no language. Slim it down. */
function migrate(): SavedArticle[] {
  const legacy = storage.get<unknown>(LEGACY_KEY, []);
  if (!Array.isArray(legacy) || legacy.length === 0) return [];
  const now = Date.now();
  const out = (legacy as LegacySaved[])
    .filter((a) => a && typeof a.title === "string")
    .slice(0, MAX_SAVED)
    .map((a, i): SavedArticle => ({
      id: articleId("en", a.title!),
      lang: "en",
      title: a.title!,
      extract: typeof a.extract === "string" ? a.extract.slice(0, 600) : "",
      image:
        a.thumbnail && typeof a.thumbnail.source === "string"
          ? { src: a.thumbnail.source, width: a.thumbnail.width, height: a.thumbnail.height }
          : undefined,
      savedAt: now - i,
      read: !!a.read,
    }));
  storage.set(KEY, out);
  storage.remove(LEGACY_KEY);
  return out;
}

function load(): SavedArticle[] {
  const stored = storage.get<unknown>(KEY, null);
  if (Array.isArray(stored)) {
    return (stored as SavedArticle[])
      .filter((a) => a && typeof a === "object" && typeof a.title === "string" && isLang(a.lang))
      .slice(0, MAX_SAVED)
      .map((a) => {
        // Older or hand-edited data can lack fields the UI assumes are strings; never let that crash a screen.
        const img = a.image as Partial<WikiImage> | undefined;
        const image =
          img && typeof img.src === "string" && Number.isFinite(img.width) && Number.isFinite(img.height)
            ? (img as WikiImage)
            : undefined;
        return {
          ...a,
          id: typeof a.id === "string" && a.id ? a.id : articleId(a.lang, a.title),
          extract: typeof a.extract === "string" ? a.extract : "",
          savedAt: Number.isFinite(a.savedAt) ? a.savedAt : 0,
          read: a.read === true,
          list: typeof a.list === "string" && a.list.trim() ? a.list.trim().slice(0, 40) : undefined,
          image,
        };
      });
  }
  return migrate();
}

function loadLists(): string[] {
  const raw = storage.get<unknown>(LISTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const names = raw
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim().slice(0, 40));
  return [...new Set(names)].slice(0, MAX_LISTS);
}

interface SavedContextValue {
  saved: SavedArticle[];
  isSaved: (id: string) => boolean;
  toggleSave: (article: Article) => boolean;
  toggleRead: (id: string) => void;
  remove: (id: string) => void;
  restore: (item: SavedArticle) => void;
  restoreMany: (items: SavedArticle[]) => void;
  clear: () => void;
  /** Collections: every name in use, including empty ones. */
  lists: string[];
  addList: (name: string) => void;
  deleteList: (name: string) => void;
  setList: (id: string, list?: string) => void;
}

const SavedContext = createContext<SavedContextValue | null>(null);

export function SavedProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<SavedArticle[]>(load);
  const [extraLists, setExtraLists] = useState<string[]>(loadLists);

  const commit = useCallback((next: SavedArticle[]) => {
    const trimmed = next.slice(0, MAX_SAVED);
    storage.set(KEY, trimmed);
    return trimmed;
  }, []);

  // Keep several open tabs in step (both saved articles and collections).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setSaved(load());
      if (e.key === LISTS_KEY) setExtraLists(loadLists());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const ids = useMemo(() => new Set(saved.map((a) => a.id)), [saved]);
  const idsRef = useRef(ids);
  useEffect(() => {
    idsRef.current = ids;
  }, [ids]);

  const isSaved = useCallback((id: string) => ids.has(id), [ids]);

  // Ref-backed so toggleSave keeps a stable reference and doesn't break React.memo on feed plates.
  const toggleSave = useCallback(
    (article: Article) => {
      const exists = idsRef.current.has(article.id);
      // Update the lookup right away (the effect below only runs after the next render), so a second
      // toggle in the same tick sees the first one instead of double-saving or double-toasting.
      const nextIds = new Set(idsRef.current);
      if (exists) nextIds.delete(article.id);
      else nextIds.add(article.id);
      idsRef.current = nextIds;
      setSaved((prev) =>
        commit(
          exists
            ? prev.filter((a) => a.id !== article.id)
            : [
                {
                  id: article.id,
                  lang: article.lang,
                  title: article.title,
                  extract: article.extract.slice(0, 600),
                  description: article.description,
                  image: article.image,
                  savedAt: Date.now(),
                  read: false,
                  topic: article.topic,
                },
                ...prev.filter((a) => a.id !== article.id),
              ]
        )
      );
      return !exists;
    },
    [commit]
  );

  const toggleRead = useCallback(
    (id: string) =>
      setSaved((prev) => commit(prev.map((a) => (a.id === id ? { ...a, read: !a.read } : a)))),
    [commit]
  );

  const remove = useCallback(
    (id: string) => setSaved((prev) => commit(prev.filter((a) => a.id !== id))),
    [commit]
  );

  const restore = useCallback(
    (item: SavedArticle) =>
      setSaved((prev) =>
        prev.some((a) => a.id === item.id)
          ? prev
          : commit([...prev, item].sort((a, b) => b.savedAt - a.savedAt))
      ),
    [commit]
  );

  const restoreMany = useCallback(
    (items: SavedArticle[]) => {
      if (items.length === 0) return;
      setSaved((prev) => {
        const existing = new Set(prev.map((a) => a.id));
        const fresh = items.filter((i) => !existing.has(i.id));
        if (fresh.length === 0) return prev;
        return commit([...prev, ...fresh].sort((a, b) => b.savedAt - a.savedAt));
      });
    },
    [commit]
  );

  const clear = useCallback(() => {
    setSaved(commit([]));
    setExtraLists([]);
    storage.remove(LISTS_KEY);
  }, [commit]);

  const lists = useMemo(
    () => [...new Set([...extraLists, ...saved.map((a) => a.list).filter((l): l is string => !!l)])],
    [extraLists, saved]
  );

  const addList = useCallback((name: string) => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    setExtraLists((prev) => {
      const next = prev.includes(n) || prev.length >= MAX_LISTS ? prev : [...prev, n];
      storage.set(LISTS_KEY, next);
      return next;
    });
  }, []);

  const deleteList = useCallback(
    (name: string) => {
      setExtraLists((prev) => {
        const next = prev.filter((l) => l !== name);
        storage.set(LISTS_KEY, next);
        return next;
      });
      setSaved((prev) => commit(prev.map((a) => (a.list === name ? { ...a, list: undefined } : a))));
    },
    [commit]
  );

  const setList = useCallback(
    (id: string, list?: string) => {
      const clean = list?.trim().slice(0, 40) || undefined;
      setSaved((prev) => commit(prev.map((a) => (a.id === id ? { ...a, list: clean } : a))));
    },
    [commit]
  );

  const value = useMemo(
    () => ({
      saved,
      isSaved,
      toggleSave,
      toggleRead,
      remove,
      restore,
      restoreMany,
      clear,
      lists,
      addList,
      deleteList,
      setList,
    }),
    [saved, isSaved, toggleSave, toggleRead, remove, restore, restoreMany, clear, lists, addList, deleteList, setList]
  );

  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSaved() {
  const ctx = useContext(SavedContext);
  if (!ctx) throw new Error("useSaved must be used within SavedProvider");
  return ctx;
}
