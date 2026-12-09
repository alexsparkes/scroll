import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Share2 } from "lucide-react";
import { TOPICS, type TopicId } from "../lib/topics";
import { useTopicImages } from "../lib/useTopicImages";
import { toneFor } from "../lib/tone";
import type { Mode } from "../lib/profile";
import { useProfile } from "../state/profile";
import { streakOf, useStats, weekOf } from "../state/stats";
import { TasteInvite } from "../components/TasteInvite";
import { tasteLink } from "../lib/links";
import { shareText } from "../lib/share";
import { useToast } from "../state/toast";

const MODES: Mode[] = ["random", "balanced", "focused"];

const LEVELS = [
  { key: "off", weight: 0 },
  { key: "less", weight: 0.1 },
  { key: "some", weight: 0.5 },
  { key: "more", weight: 1.2 },
] as const;

const levelOf = (w: number) => (w <= 0 ? "off" : w >= 0.8 ? "more" : w >= 0.3 ? "some" : "less");

export default function Mix() {
  const { t } = useTranslation();
  const { profile, setWeight, setMode, retakeQuiz, exportCode, importCode, reset } = useProfile();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [bad, setBad] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const stats = useStats();
  const week = weekOf(stats);
  const streak = streakOf(stats);
  const top = TOPICS.filter(({ id }) => profile.weights[id as TopicId] >= 0.8)
    .sort((a, b) => profile.weights[b.id as TopicId] - profile.weights[a.id as TopicId])
    .slice(0, 3)
    .map(({ id }) => t(`topics.${id}`));
  const images = useTopicImages();

  const share = async () => {
    const url = tasteLink(exportCode());
    try {
      if (typeof navigator.share === "function") await navigator.share({ title: t("mix.title"), url });
      else {
        await navigator.clipboard.writeText(url);
        toast.show(t("mix.shared"));
      }
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setCode(url);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportCode());
      toast.show(t("mix.exported"));
    } catch {
      setCode(exportCode());
    }
  };

  return (
    <div className="page page-narrow">
      <Link to="/more" className="btn mb-8">
        <ArrowLeft size={16} aria-hidden="true" /> {t("nav.more")}
      </Link>
      <h1 className="page-title">{t("mix.title")}</h1>
      <p className="mt-4 max-w-[56ch] font-text text-[1.1875rem] leading-relaxed text-ink-2">{t("mix.intro")}</p>
      <p className="mt-2 text-sm text-muted tnum">
        {profile.signals > 0 ? t("mix.signals", { count: profile.signals }) : t("mix.none")}
      </p>

      <TasteInvite />

      <section className="recap" aria-labelledby="week-h">
        <h2 id="week-h" className="section-title">
          {t("recap.title")}
        </h2>
        {week.r + week.s + week.q === 0 ? (
          <p className="mt-2 text-muted">{t("recap.empty")}</p>
        ) : (
          <p className="mt-3 font-text text-[1.1875rem] leading-relaxed text-ink-2">
            {t("recap.line", { read: week.r, saved: week.s })}
            {week.q > 0 && ` ${t("recap.quiz", { right: week.c, total: week.q })}`}
            {top.length > 0 && ` ${t("recap.mostly", { topics: top.join(", ") })}`}
          </p>
        )}
        {streak > 1 && <p className="mt-2 font-semibold tnum">{t("daily.streak", { count: streak })}</p>}
        {week.r + week.s + week.q > 0 && (
          <div className="mt-4">
            <button
              type="button"
              className="btn !min-h-10"
              onClick={() => {
                const lines = [
                  t("recap.line", { read: week.r, saved: week.s }),
                  week.q > 0 ? t("recap.quiz", { right: week.c, total: week.q }) : "",
                  top.length > 0 ? t("recap.mostly", { topics: top.join(", ") }) : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                void shareText(
                  t("recap.title"),
                  `${lines}\nscroll.alexspark.es`,
                  undefined,
                  t("recap.copied"),
                  t("share.failed"),
                  toast.show
                );
              }}
            >
              <Share2 size={16} aria-hidden="true" /> {t("recap.share")}
            </button>
          </div>
        )}
      </section>

      <div className="mt-12 grid gap-14">
        <section aria-labelledby="mode-h">
          <h2 id="mode-h" className="section-title mb-5">
            {t("mix.modeLabel")}
          </h2>
          <div className="segmented" role="group" aria-label={t("mix.modeLabel")}>
            {MODES.map((m) => (
              <button key={m} type="button" aria-pressed={profile.mode === m} onClick={() => setMode(m)}>
                {t(`mix.${m}`)}
              </button>
            ))}
          </div>
          <p className="mt-4 max-w-[56ch] text-muted">{t(`mix.${profile.mode}Hint`)}</p>
        </section>

        {profile.mode !== "random" && (
          <section aria-labelledby="topics-h">
            <h2 id="topics-h" className="section-title">
              {t("mix.topicsTitle")}
            </h2>
            <p className="mt-1 mb-6 text-muted">{t("mix.topicsHint")}</p>
            <ul className="m-0 grid list-none gap-1 p-0">
              {TOPICS.map(({ id, tile }) => {
                const w = profile.weights[id as TopicId];
                const level = levelOf(w);
                return (
                  <li key={id} className="mix-row">
                    <span className="mix-thumb" style={{ background: toneFor(id) }} aria-hidden="true">
                      {images[tile] && <img src={images[tile]} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" />}
                    </span>
                    <span id={`w-${id}`} className="mix-name">
                      {t(`topics.${id}`)}
                    </span>
                    <div className="segmented segmented-sm" role="group" aria-labelledby={`w-${id}`}>
                      {LEVELS.map((l) => (
                        <button
                          key={l.key}
                          type="button"
                          aria-pressed={level === l.key}
                          onClick={() => setWeight(id, l.weight)}
                        >
                          {t(`mix.${l.key}`)}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby="tools-h">
          <h2 id="tools-h" className="section-title mb-5">
            {t("more.interests")}
          </h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn" onClick={retakeQuiz}>
              {t("mix.retake")}
            </button>
            <button type="button" className="btn" onClick={share}>
              {t("mix.share")}
            </button>
            <button type="button" className="btn" onClick={copy}>
              {t("mix.export")}
            </button>
          </div>
          <p className="mt-3 max-w-[56ch] text-sm text-muted">{t("mix.codeHint")}</p>

          <form
            className="mt-6 grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const ok = importCode(code.trim());
              setBad(!ok);
              if (ok) {
                setCode("");
                toast.show(t("mix.imported"));
              }
            }}
          >
            <label htmlFor="code" className="font-semibold">
              {t("mix.importLabel")}
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="code"
                className="field min-w-0 flex-1"
                value={code}
                maxLength={512}
                placeholder={t("mix.importPlaceholder")}
                aria-invalid={bad}
                onChange={(e) => {
                  setCode(e.target.value);
                  setBad(false);
                }}
              />
              <button type="submit" className="btn" disabled={!code.trim()}>
                {t("mix.importApply")}
              </button>
            </div>
            {bad && (
              <p role="alert" className="text-sm font-semibold text-accent-ink">
                {t("mix.importBad")}
              </p>
            )}
          </form>

          <div className="mt-8">
            {confirming ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="mr-2 font-semibold">{t("mix.resetConfirm")}</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    reset();
                    toast.show(t("mix.resetDone"));
                  }}
                >
                  {t("mix.resetYes")}
                </button>
                <button type="button" className="btn" onClick={() => setConfirming(false)}>
                  {t("mix.resetNo")}
                </button>
              </div>
            ) : (
              <button type="button" className="btn" onClick={() => setConfirming(true)}>
                {t("mix.reset")}
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
