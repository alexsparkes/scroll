import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import en, { type Resources } from "./locales/en";
import { LANGUAGES, isLang, type LangCode } from "./lib/wiki";

const supportedLngs = LANGUAGES.map((l) => l.code);

/** Non-English locales are code-split and downloaded only when needed (~90 KB saved on initial load). */
const loaders: Record<Exclude<LangCode, "en">, () => Promise<{ default: Resources }>> = {
  es: () => import("./locales/es"),
  fr: () => import("./locales/fr"),
  de: () => import("./locales/de"),
  pt: () => import("./locales/pt"),
  it: () => import("./locales/it"),
  ja: () => import("./locales/ja"),
};

const loaded = new Set<string>(["en"]);

export async function loadLocale(code: string): Promise<void> {
  const base = code.split("-")[0];
  if (!isLang(base) || base === "en" || loaded.has(base)) return;
  try {
    const mod = await loaders[base]();
    i18n.addResourceBundle(base, "translation", mod.default, true, true);
    loaded.add(base);
  } catch {
    /* fall back gracefully to English */
  }
}

export async function switchLanguage(code: LangCode): Promise<void> {
  await loadLocale(code);
  await i18n.changeLanguage(code);
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    fallbackLng: "en",
    supportedLngs,
    nonExplicitSupportedLngs: true,
    load: "languageOnly",
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: "scroll.lang",
      caches: ["localStorage"],
    },
    react: { useSuspense: false },
  });

const syncHtmlLang = (lng?: string) => {
  const base = (lng ?? "en").split("-")[0];
  document.documentElement.lang = base;
  if (base !== "en" && !loaded.has(base)) {
    void loadLocale(base).then(() => {
      if (loaded.has(base)) void i18n.changeLanguage(base);
    });
  }
};

// Use the DETECTED language, not `resolvedLanguage`: until a non-English bundle has loaded, i18next
// resolves to "en", which would skip loading the person's saved language on every page load.
syncHtmlLang(i18n.language || i18n.resolvedLanguage);
i18n.on("languageChanged", syncHtmlLang);

export default i18n;
