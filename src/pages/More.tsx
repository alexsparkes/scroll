import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  CalendarPlus,
  Check,
  ChevronRight,
  Compass,
  Database,
  Download,
  Globe,
  Info,
  Palette,
  Upload,
} from "lucide-react";
import { downloadReminder } from "../lib/reminder";
import { dailyLink } from "../lib/links";
import { applyBackup, consumeRestoredFlag, downloadBackup, parseBackup, type ParsedBackup } from "../lib/backup";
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
import { GoalCard } from "../components/DiscoverExtras";
import { useSlidingIndicator } from "../lib/useSlidingIndicator";

const THEMES: ThemePref[] = ["system", "light", "dark"];

const SECTIONS = [
  { id: "opt-reading", labelKey: "reading.title", icon: BookOpen },
  { id: "opt-appearance", labelKey: "more.appearance", icon: Palette },
  { id: "opt-language", labelKey: "more.language", icon: Globe },
  { id: "opt-feed", labelKey: "more.interests", icon: Compass },
  { id: "opt-data", labelKey: "more.data", icon: Database },
  { id: "opt-about", labelKey: "more.about", icon: Info },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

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
  const [pendingBackup, setPendingBackup] = useState<Extract<ParsedBackup, { ok: true }> | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const [reminderTime, setReminderTime] = useState("09:00");
  const [active, setActive] = useState<SectionId>("opt-reading");
  const navRef = useRef<HTMLElement>(null);
  useSlidingIndicator(navRef, '.options-nav-btn[aria-current="true"]', active);
  const lockedRef = useRef(false);
  const lockTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const elements = SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null
    );
    if (elements.length === 0) return;

    const visible = new Set<SectionId>();

    const pickActive = () => {
      if (lockedRef.current) return;
      if (window.scrollY < 40) {
        setActive(SECTIONS[0].id);
        return;
      }
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (atBottom) {
        setActive(SECTIONS[SECTIONS.length - 1].id);
        return;
      }
      for (const s of SECTIONS) {
        if (visible.has(s.id)) {
          setActive(s.id);
          return;
        }
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id as SectionId;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        pickActive();
      },
      { rootMargin: "-96px 0px -60% 0px", threshold: 0 }
    );

    for (const el of elements) observer.observe(el);
    window.addEventListener("scroll", pickActive, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", pickActive);
      if (lockTimerRef.current !== null) window.clearTimeout(lockTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const btn = nav.querySelector<HTMLButtonElement>('[aria-current="true"]');
    if (!btn) return;
    const left = btn.offsetLeft - nav.clientWidth / 2 + btn.clientWidth / 2;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nav.scrollTo({ left: Math.max(0, left), behavior: reduced ? "auto" : "smooth" });
  }, [active]);

  const jumpTo = (id: SectionId) => {
    setActive(id);
    lockedRef.current = true;
    if (lockTimerRef.current !== null) window.clearTimeout(lockTimerRef.current);
    lockTimerRef.current = window.setTimeout(() => {
      lockedRef.current = false;
      lockTimerRef.current = null;
    }, 700);
    const el = document.getElementById(id);
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  // After a restore the page reloads (the stores are module-level); say it worked once it is back.
  useEffect(() => {
    if (consumeRestoredFlag()) toast.show(t("more.backupRestored"));
  }, [t, toast]);

  const pickBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    let parsed: ParsedBackup = { ok: false };
    try {
      if (file.size <= 8 * 1024 * 1024) parsed = parseBackup(await file.text());
    } catch {
      /* unreadable file: handled as invalid below */
    }
    if (!parsed.ok) {
      toast.show(t("more.backupInvalid"));
      return;
    }
    setPendingBackup(parsed);
  };

  const restoreBackup = () => {
    if (!pendingBackup) return;
    if (!applyBackup(pendingBackup.backup)) {
      setPendingBackup(null);
      toast.show(t("more.backupFailed"));
      return;
    }
    window.location.reload();
  };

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
    <div className="page">
      <header className="mb-8 lg:mb-12">
        <h1 className="page-title">{t("more.title")}</h1>
      </header>

      <div className="options-layout grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[224px_minmax(0,1fr)] lg:items-start lg:gap-14">
        <nav
          ref={navRef}
          aria-label={t("more.navLabel")}
          className="options-nav sticky top-0 z-10 -mx-5 flex gap-1.5 overflow-x-auto border-b border-line bg-bg px-5 py-3 lg:top-10 lg:mx-0 lg:flex-col lg:overflow-visible lg:border-b-0 lg:bg-transparent lg:p-0"
        >
          <span className="options-indicator" aria-hidden="true" />
          {SECTIONS.map(({ id, labelKey, icon: Icon }) => {
            const isCurrent = active === id;
            return (
              <button
                key={id}
                type="button"
                className={`options-nav-btn inline-flex flex-none items-center gap-2.5 rounded-full px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors lg:w-full lg:rounded-xl lg:px-3.5 lg:py-2.5 lg:text-[0.9375rem] ${
                  isCurrent
                    ? "text-ink"
                    : "text-muted hover:text-ink"
                }`}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => jumpTo(id)}
              >
                <Icon
                  size={18}
                  strokeWidth={isCurrent ? 2.2 : 1.85}
                  className={isCurrent ? "text-accent-ink" : undefined}
                  aria-hidden="true"
                />
                <span>{t(labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="options-sections grid min-w-0 gap-12 lg:gap-14">
          <section id="opt-reading" aria-labelledby="read-h" className="scroll-mt-24">
            <h2 id="read-h" className="section-title">
              {t("reading.title")}
            </h2>
            <p className="mt-1 mb-6 text-muted">{t("reading.hint")}</p>
            <ReadingSettings />
            <div className="mt-8">
              <GoalCard />
            </div>
          </section>

          <section id="opt-appearance" aria-labelledby="theme-h" className="scroll-mt-24 border-t border-line pt-12">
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

          <section id="opt-language" aria-labelledby="lang-h" className="scroll-mt-24 border-t border-line pt-12">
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

          <section id="opt-feed" aria-labelledby="int-h" className="scroll-mt-24 border-t border-line pt-12">
            <h2 id="int-h" className="section-title">
              {t("more.interests")}
            </h2>
            <p className="mt-1 mb-5 text-muted">{t("more.interestsHint")}</p>
            <Link to="/mix" className="btn">
              {t("more.editInterests")}
              <ChevronRight size={16} aria-hidden="true" />
            </Link>

            <div className="mt-8">
              <h3 id="reminder-h" className="mb-3 text-sm font-bold tracking-wide text-muted">
                {t("more.reminder")}
              </h3>
              <div className="setting-row">
                <p className="min-w-0 text-sm text-muted">{t("more.reminderHint")}</p>
                <div className="flex flex-none flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    {t("more.reminderTime")}
                    <input
                      type="time"
                      value={reminderTime}
                      onChange={(e) => setReminderTime(e.target.value)}
                      className="min-h-11 rounded-xl border border-line bg-surface px-3 text-base text-ink"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      downloadReminder({
                        time: reminderTime,
                        title: t("daily.title"),
                        description: t("more.reminderEvent"),
                        url: dailyLink(),
                      });
                      toast.show(t("more.reminderSaved"));
                    }}
                  >
                    <CalendarPlus size={16} aria-hidden="true" /> {t("more.reminderAdd")}
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-8">
              <h3 id="safety-h" className="mb-3 text-sm font-bold tracking-wide text-muted">
                {t("more.safety")}
              </h3>
              <div className="grid gap-3">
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
            </div>
          </section>

          <section id="opt-data" aria-labelledby="data-h" className="scroll-mt-24 border-t border-line pt-12">
            <h2 id="data-h" className="section-title">
              {t("more.data")}
            </h2>
            <p className="mt-1 mb-5 text-muted">{t("more.dataHint")}</p>
            {canInstall && (
              <div className="mb-5">
                <button type="button" className="btn btn-primary" onClick={() => void promptInstall()}>
                  <Download size={16} aria-hidden="true" /> {t("more.install")}
                </button>
              </div>
            )}
            <div className="mb-8 border-b border-line pb-8">
              <h3 className="font-semibold">{t("more.backup")}</h3>
              <p className="mt-1 mb-4 max-w-[56ch] text-sm text-muted">{t("more.backupHint")}</p>
              {pendingBackup ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="mr-2 max-w-[48ch] font-semibold">
                    {t("more.backupConfirm", { count: pendingBackup.summary.saved })}
                  </p>
                  <button type="button" className="btn btn-primary" onClick={restoreBackup}>
                    {t("more.backupRestore")}
                  </button>
                  <button type="button" className="btn" onClick={() => setPendingBackup(null)}>
                    {t("more.backupCancel")}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      downloadBackup();
                      toast.show(t("more.backupExported"));
                    }}
                  >
                    <Download size={16} aria-hidden="true" /> {t("more.backupExport")}
                  </button>
                  <button type="button" className="btn" onClick={() => backupInput.current?.click()}>
                    <Upload size={16} aria-hidden="true" /> {t("more.backupImport")}
                  </button>
                  <input
                    ref={backupInput}
                    type="file"
                    accept="application/json,.json"
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(e) => void pickBackup(e)}
                  />
                </div>
              )}
            </div>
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
                <button
                  type="button"
                  className="btn"
                  disabled={saved.length === 0}
                  onClick={() => setConfirming("saved")}
                >
                  {t("more.clearSaved")}
                </button>
                <button type="button" className="btn" onClick={() => setConfirming("all")}>
                  {t("more.clearAll")}
                </button>
              </div>
            )}
          </section>

          <section id="opt-about" aria-labelledby="about-h" className="scroll-mt-24 border-t border-line pt-12">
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
    </div>
  );
}
