import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { LANGUAGES } from "../lib/wiki";
import { useLang } from "../lib/useLang";
import { useTheme, type ThemePref } from "../state/theme";
import { useSaved } from "../state/saved";
import { useToast } from "../state/toast";
import { ReadingSettings } from "../components/ReadingSettings";

const THEMES: ThemePref[] = ["system", "light", "dark"];

export default function More() {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const { pref, setPref } = useTheme();
  const { saved, clear } = useSaved();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="page page-narrow">
      <h1 className="page-title mb-12">{t("more.title")}</h1>

      <div className="grid gap-14">
        <section aria-labelledby="lang-h">
          <h2 id="lang-h" className="section-title">
            {t("more.language")}
          </h2>
          <p className="mt-1 mb-5 text-muted">{t("more.languageHint")}</p>
          <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
            {LANGUAGES.map((l) => {
              const on = l.code === lang;
              return (
                <li key={l.code}>
                  <button
                    type="button"
                    lang={l.code}
                    aria-pressed={on}
                    onClick={() => void i18n.changeLanguage(l.code)}
                    className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-4 text-left font-semibold transition-colors ${
                      on
                        ? "border-ink bg-ink text-bg"
                        : "border-line bg-surface text-ink hover:bg-raised"
                    }`}
                  >
                    {l.native}
                    {on && <Check size={18} strokeWidth={2.6} aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="int-h">
          <h2 id="int-h" className="section-title">
            {t("more.interests")}
          </h2>
          <p className="mt-1 mb-5 text-muted">{t("more.interestsHint")}</p>
          <Link to="/mix" className="btn">
            {t("more.editInterests")}
          </Link>
        </section>

        <section aria-labelledby="read-h">
          <h2 id="read-h" className="section-title">
            {t("reading.title")}
          </h2>
          <p className="mt-1 mb-5 text-muted">{t("reading.hint")}</p>
          <ReadingSettings />
        </section>

        <section aria-labelledby="theme-h">
          <h2 id="theme-h" className="section-title mb-5">
            {t("more.appearance")}
          </h2>
          <div className="segmented" role="group" aria-label={t("more.appearance")}>
            {THEMES.map((p) => (
              <button key={p} type="button" aria-pressed={pref === p} onClick={() => setPref(p)}>
                {t(`more.${p}`)}
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="data-h">
          <h2 id="data-h" className="section-title">
            {t("more.data")}
          </h2>
          <p className="mt-1 mb-5 text-muted">{t("more.dataHint")}</p>
          {confirming ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="mr-2 font-semibold">{t("more.clearConfirm", { count: saved.length })}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  clear();
                  setConfirming(false);
                  toast.show(t("more.clearedToast"));
                }}
              >
                {t("more.clearYes")}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                {t("more.clearNo")}
              </button>
            </div>
          ) : (
            <button type="button" className="btn" disabled={saved.length === 0} onClick={() => setConfirming(true)}>
              {t("more.clearSaved")}
            </button>
          )}
        </section>

        <section aria-labelledby="about-h">
          <h2 id="about-h" className="section-title">
            {t("more.about")}
          </h2>
          <p className="mt-3 max-w-[56ch] font-text text-[1.1875rem] leading-relaxed text-ink-2">
            {t("more.description")}
          </p>
          <ul className="m-0 mt-6 grid list-none gap-1 p-0 text-lg font-semibold">
            <li>
              <a
                className="inline-flex min-h-11 items-center underline decoration-accent decoration-2 underline-offset-[0.25em]"
                href="https://github.com/alexsparkes/scroll"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("more.repository")}
              </a>
            </li>
            <li>
              <a
                className="inline-flex min-h-11 items-center underline decoration-accent decoration-2 underline-offset-[0.25em]"
                href="https://alexspark.es"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("more.madeBy")} · {t("more.portfolio")}
              </a>
            </li>
          </ul>
          <p className="mt-10 max-w-[62ch] text-sm leading-relaxed text-muted">{t("more.attribution")}</p>
          <p className="mt-4 text-sm text-muted tnum">{t("more.version", { version: __APP_VERSION__ })}</p>
        </section>
      </div>
    </div>
  );
}
