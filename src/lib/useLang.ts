import { useTranslation } from "react-i18next";
import { DEFAULT_LANG, isLang, type LangCode } from "./wiki";

/** The active UI language, which is also the Wikipedia edition we read from. */
export function useLang(): LangCode {
  const { i18n } = useTranslation();
  const code = (i18n.resolvedLanguage ?? i18n.language ?? DEFAULT_LANG).split("-")[0];
  return isLang(code) ? code : DEFAULT_LANG;
}
