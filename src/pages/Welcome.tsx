import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check } from "lucide-react";
import { buildAdaptivePairs, TOPICS, type AdaptivePair, type TopicId } from "../lib/topics";
import { fetchTileImages } from "../lib/discovery";
import { useTopicImages } from "../lib/useTopicImages";
import { toneFor } from "../lib/tone";
import type { PairChoice } from "../lib/profile";
import { useProfile } from "../state/profile";
import { useLang } from "../lib/useLang";
import { loadFascinationIndex, warmFirstGems } from "../lib/fascination";
import { TasteInvite } from "../components/TasteInvite";

const MIN_PICKS = 3;

export default function Welcome() {
  const { t } = useTranslation();
  const { completeQuiz, skipQuiz, profile } = useProfile();
  const lang = useLang();
  const returning = profile.picks.length > 0;
  const [step, setStep] = useState(0); // 0 = topics, 1..n = adaptive pairs
  const [picks, setPicks] = useState<TopicId[]>(profile.picks);
  const [pairs, setPairs] = useState<AdaptivePair[]>([]);
  const [choices, setChoices] = useState<(PairChoice | null)[]>([]);
  const topicImages = useTopicImages();
  const [pairImages, setPairImages] = useState<Record<string, string>>({});

  // Lazily fetch only the exemplar photos needed for this session's adaptive pairs.
  useEffect(() => {
    if (pairs.length === 0) return;
    const needed = [...new Set(pairs.flatMap((p) => [p.a.exemplar.img, p.b.exemplar.img]))];
    const ctrl = new AbortController();
    fetchTileImages(needed, ctrl.signal)
      .then(setPairImages)
      .catch(() => {});
    return () => ctrl.abort();
  }, [pairs]);

  // Nothing else happens while the visitor chooses, so use the time: fetch the curated index and
  // preload the first plate's photographs, steered by their picks once they have made three.
  useEffect(() => {
    void loadFascinationIndex(lang);
  }, [lang]);
  useEffect(() => {
    const timer = window.setTimeout(() => void warmFirstGems(lang, picks.length >= MIN_PICKS ? picks : []), 500);
    return () => window.clearTimeout(timer);
  }, [lang, picks]);

  const left = Math.max(0, MIN_PICKS - picks.length);
  const pair = step > 0 ? pairs[step - 1] ?? null : null;

  const startPairs = () => {
    const generated = buildAdaptivePairs(picks);
    setPairs(generated);
    setChoices(generated.map(() => null));
    setStep(1);
  };

  const finish = (final: (PairChoice | null)[]) =>
    completeQuiz(
      picks,
      final.filter((x): x is PairChoice => !!x)
    );

  const choose = (side: "a" | "b") => {
    if (!pair) return;
    const winner = pair[side].topic;
    const loser = pair[side === "a" ? "b" : "a"].topic;
    const pickChoice: PairChoice = { winner, loser, kind: pair.kind };
    const next = choices.map((c, i) => (i === step - 1 ? pickChoice : c));
    setChoices(next);
    if (step === pairs.length) finish(next);
    else setStep(step + 1);
  };

  const tiles = useMemo(() => TOPICS, []);

  return (
    // overflow-y: visible so the footer's `sticky` pins to the viewport (the page scrolls, not .welcome).
    <div className="welcome" style={{ overflowY: "visible" }}>
      <div className="welcome-inner">
        <TasteInvite />
        <header className="welcome-head">
          <div className="flex items-center justify-between gap-3">
            {step > 0 ? (
              <button type="button" className="btn" onClick={() => setStep(step - 1)}>
                <ArrowLeft size={16} aria-hidden="true" /> {t("welcome.back")}
              </button>
            ) : (
              <span />
            )}
            {step > 0 ? (
              <button type="button" className="btn" onClick={() => finish(choices)}>
                {t("welcome.skipRest")}
              </button>
            ) : returning ? (
              <button type="button" className="btn" onClick={skipQuiz}>
                {t("welcome.keep")}
              </button>
            ) : (
              <span />
            )}
          </div>
          {!pair && (
            <p className="mt-8 flex items-center gap-2.5 text-muted">
              <img src="/scroll-logo.svg" alt="" width={28} height={28} />
              <span>
                <span className="font-display text-[1.375rem] leading-none text-ink">Scroll</span>
                <span className="ml-2 text-sm">{t("app.tagline")}</span>
              </span>
            </p>
          )}
          <h1 className={`page-title ${pair ? "mt-8" : "mt-5"}`}>{pair ? t("welcome.pairsTitle") : t("welcome.title")}</h1>
          <p className="mt-3 max-w-[48ch] text-lg text-muted">
            {pair
              ? pair.kind === "wildcard"
                ? t("welcome.wildcardSubtitle")
                : t("welcome.pairsSubtitle")
              : t("welcome.subtitle")}
          </p>
          {pair && (
            <p className="mt-2 text-sm text-muted tnum">{t("welcome.step", { n: step, total: pairs.length })}</p>
          )}
        </header>

        {!pair ? (
          <>
            <ul className="tiles" role="group" aria-label={t("welcome.title")}>
              {tiles.map(({ id, tile }) => {
                const on = picks.includes(id);
                const img = topicImages[tile];
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      className="tile"
                      style={{ background: toneFor(id) }}
                      onClick={() =>
                        setPicks((cur) => (cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id]))
                      }
                    >
                      {img && <img src={img} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" />}
                      <span className="tile-label">{t(`topics.${id}`)}</span>
                      {on && (
                        <span className="tile-check" aria-hidden="true">
                          <Check size={16} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="welcome-foot flex-col items-center gap-2 sm:flex-row sm:justify-center sm:gap-3">
              {left > 0 ? (
                <>
                  <button type="button" className="btn btn-primary w-full sm:w-auto sm:min-w-56" disabled>
                    {t("welcome.pickMore", { count: left })}
                  </button>
                  {!returning && (
                    <button type="button" className="btn w-full sm:w-auto" onClick={skipQuiz}>
                      {t("welcome.skip")}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-primary w-full sm:w-auto sm:min-w-56" onClick={() => finish([])}>
                    {t("welcome.finish")}
                  </button>
                  <button type="button" className="btn w-full sm:w-auto" onClick={startPairs}>
                    {t("welcome.fineTune")}
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="pair">
            {(["a", "b"] as const).map((side) => {
              const s = pair[side];
              const img = pairImages[s.exemplar.img];
              return (
                <button
                  key={`${pair.id}-${side}`}
                  type="button"
                  className="pair-card"
                  style={{ background: toneFor(`${s.topic}-${s.exemplar.key}`) }}
                  onClick={() => choose(side)}
                >
                  {img && <img src={img} alt="" decoding="async" crossOrigin="anonymous" />}
                  <span className="pair-label">{t(`exemplars.${s.topic}.${s.exemplar.key}`)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
