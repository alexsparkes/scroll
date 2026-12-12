import type { ReactNode } from "react";
import { Bookmark } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Article } from "../lib/wiki";
import { seedArticle } from "../lib/readerCache";
import { Thumb } from "./Thumb";
import { useSaved } from "../state/saved";
import { useReader } from "../state/reader";
import { useToast } from "../state/toast";
import { useProfile } from "../state/profile";

interface Props {
  article: Article;
  /** Optional extra line shown above the extract (rank, year, views…). */
  lead?: ReactNode;
  /** Replaces the default save button. */
  actions?: ReactNode;
  hideExtract?: boolean;
}

/** One article in a list: opens the reader, saves with a single tap. */
export function ArticleRow({ article, lead, actions, hideExtract }: Props) {
  const { t } = useTranslation();
  const { open } = useReader();
  const { isSaved, toggleSave } = useSaved();
  const toast = useToast();
  const { signal } = useProfile();
  const saved = isSaved(article.id);

  return (
    <li className="row">
      {lead}
      <button
        type="button"
        className="row-open"
        onClick={() => {
          signal({ lang: article.lang, title: article.title, topic: article.topic }, "read");
          seedArticle(article);
          open({ lang: article.lang, title: article.title });
        }}
      >
        <Thumb article={article} />
        <span className="min-w-0 flex-1">
          <span className="row-title block">{article.title}</span>
          {article.description && <span className="row-desc block">{article.description}</span>}
          {!hideExtract && article.extract && <span className="row-extract">{article.extract}</span>}
        </span>
      </button>
      {actions ?? (
        <button
          type="button"
          className="icon-btn self-start"
          aria-pressed={saved}
          aria-label={saved ? t("reader.unsave") : t("reader.save")}
          onClick={() => {
            const nowSaved = toggleSave(article);
            if (nowSaved) signal({ lang: article.lang, title: article.title, topic: article.topic }, "save");
            toast.show(nowSaved ? t("saved.savedToast") : t("saved.unsavedToast"));
          }}
        >
          <Bookmark size={22} className={saved ? "fill-accent text-accent" : undefined} />
        </button>
      )}
    </li>
  );
}
