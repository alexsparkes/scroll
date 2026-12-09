import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, Download } from "lucide-react";
import { LANGUAGES } from "../lib/wiki";
import { switchLanguage } from "../i18n";
import { useLang } from "../lib/useLang";
import { promptInstall, useCanInstall } from "../lib/useInstallPrompt";
import { useTheme, type ThemePref } from "../state/theme";
import { useSaved } from "../state/saved";
import { useProfile } from "../state/profile";
import { useToast } from "../state/toast";
import { setSettings, useSettings } from "../state/settings";
import { resetStats } from "../state/stats";
import { resetReading } from "../state/reading";
import { setGoal } from "../state/goal";
import { storage } from "../lib/storage";
import { ReadingSettings } from "../components/ReadingSettings";

const THEMES: ThemePref[] = ["system", "light", "dark"];

export default function More() {
  const { t } = useTranslation();
  const lang = useLang();
  const { pref, setPref } = useTheme();
  const { saved, clear } = useSaved();
  const { reset: resetProfile } = useProfile();
  const settings = useSettings();
  const toast = useToast();
  const canInstall = useCanInstall();
  const [confirming, setConfirming] = useState<"saved" | "all" | null>(null);

  const clearEverything = async () => {
    clear();
    resetProfile();
    resetStats();
    resetReading();
    setGoal(0);
    storage.remove("scroll.recent");
    storage.remove("scroll.hint.seen");
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      /* ignore */
    }
    setConfirming(null);
    toast.show(t("more.clearedAllToast"));
  };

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
                    onClick={() => void switchLanguage(l.code)}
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

        <section aria-labelledby="safety-h">
          <h2 id="safety-h" className="section-title">
            {t("more.safety")}
          </h2>
          <div className="mt-5 grid gap-3">
            <div className="setting-row">
              <div className="min-w-0">
                <p id="safe-feed-l" className="font-semibold">
                  {t("more.safeFeed")}
                </p>
                <p className="mt-0.5 text-sm text-muted">{t("more.safeFeedHint")}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-labelledby="safe-feed-l"
                aria-checked={settings.safeFeed}
                className="switch"
                onClick={() => setSettings({ safeFeed: !settings.safeFeed })}
              />
            </div>

            <div className="setting-row">
              <div className="min-w-0">
                <p id="remote-classify-l" className="font-semibold">
                  {t("more.remoteClassify")}
                </p>
                <p className="mt-0.5 text-sm text-muted">{t("more.remoteClassifyHint")}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-labelledby="remote-classify-l"
                aria-checked={settings.remoteClassify}
                className="switch"
                onClick={() => setSettings({ remoteClassify: !settings.remoteClassify })}
              />
            </div>
          </div>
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
          {confirming === "saved" ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="mr-2 font-semibold">{t("more.clearConfirm", { count: saved.length })}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  clear();
                  setConfirming(null);
                  toast.show(t("more.clearedToast"));
                }}
              >
                {t("more.clearYes")}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(null)}>
                {t("more.clearNo")}
              </button>
            </div>
          ) : confirming === "all" ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="mr-2 font-semibold">{t("more.clearAllConfirm")}</p>
              <button type="button" className="btn btn-primary" onClick={() => void clearEverything()}>
                {t("more.clearYes")}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(null)}>
                {t("more.clearNo")}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn" disabled={saved.length === 0} onClick={() => setConfirming("saved")}>
                {t("more.clearSaved")}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming("all")}>
                {t("more.clearAll")}
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="about-h">
          <h2 id="about-h" className="section-title">
            {t("more.about")}
          </h2>
          <p className="mt-3 max-w-[56ch] font-text text-[1.1875rem] leading-relaxed text-ink-2">
            {t("more.description")}
          </p>
          {canInstall && (
            <div className="mt-5">
              <button type="button" className="btn btn-primary" onClick={() => void promptInstall()}>
                <Download size={16} aria-hidden="true" /> {t("more.install")}
              </button>
            </div>
          )}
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
