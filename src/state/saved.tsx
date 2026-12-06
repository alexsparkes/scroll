import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
}

const KEY = "scroll.saved.v2";
const LEGACY_KEY = "savedArticles";
const LISTS_KEY = "scroll.lists.v1";

type LegacySaved = {
  title?: string;
  extract?: string;
  thumbnail?: { source: string; width: number; height: number };
  read?: boolean;
};

/** v1 stored whole article HTML in localStorage and had no language. Slim it down. */
function migrate(): SavedArticle[] {
  const legacy = storage.get<LegacySaved[]>(LEGACY_KEY, []);
  if (!Array.isArray(legacy) || legacy.length === 0) return [];
  const now = Date.now();
  const out = legacy
    .filter((a) => a && typeof a.title === "string")
    .map((a, i): SavedArticle => ({
      id: articleId("en", a.title!),
      lang: "en",
      title: a.title!,
      extract: (a.extract ?? "").slice(0, 600),
      image: a.thumbnail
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
  const stored = storage.get<SavedArticle[] | null>(KEY, null);
  if (Array.isArray(stored)) {
    return stored.filter((a) => a && typeof a.title === "string" && isLang(a.lang));
  }
  return migrate();
}

interface SavedContextValue {
  saved: SavedArticle[];
  isSaved: (id: string) => boolean;
  toggleSave: (article: Article) => boolean;
  toggleRead: (id: string) => void;
  remove: (id: string) => void;
  restore: (item: SavedArticle) => void;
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
  const [extraLists, setExtraLists] = useState<string[]>(() => storage.get<string[]>(LISTS_KEY, []));

  const commit = useCallback((next: SavedArticle[]) => {
    storage.set(KEY, next);
    return next;
  }, []);

  // Keep several open tabs in step.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setSaved(load());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const ids = useMemo(() => new Set(saved.map((a) => a.id)), [saved]);
  const isSaved = useCallback((id: string) => ids.has(id), [ids]);

  const toggleSave = useCallback(
    (article: Article) => {
      const exists = ids.has(article.id);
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
                },
                ...prev,
              ]
        )
      );
      return !exists;
    },
    [ids, commit]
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

  const clear = useCallback(() => setSaved(commit([])), [commit]);

  const lists = useMemo(
    () => [...new Set([...extraLists, ...saved.map((a) => a.list).filter((l): l is string => !!l)])],
    [extraLists, saved]
  );
  const addList = useCallback((name: string) => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    setExtraLists((prev) => {
      const next = prev.includes(n) ? prev : [...prev, n];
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
    (id: string, list?: string) =>
      setSaved((prev) => commit(prev.map((a) => (a.id === id ? { ...a, list } : a)))),
    [commit]
  );

  const value = useMemo(
    () => ({ saved, isSaved, toggleSave, toggleRead, remove, restore, clear, lists, addList, deleteList, setList }),
    [saved, isSaved, toggleSave, toggleRead, remove, restore, clear, lists, addList, deleteList, setList]
  );

  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSaved() {
  const ctx = useContext(SavedContext);
  if (!ctx) throw new Error("useSaved must be used within SavedProvider");
  return ctx;
}
