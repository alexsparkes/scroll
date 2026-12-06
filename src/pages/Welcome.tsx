import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check } from "lucide-react";
import { PAIRS, TOPICS, type TopicId } from "../lib/topics";
import { fetchTileImages } from "../lib/discovery";
import { toneFor } from "../lib/tone";
import { useProfile } from "../state/profile";
import { TasteInvite } from "../components/TasteInvite";

const MIN_PICKS = 3;

export default function Welcome() {
  const { t } = useTranslation();
  const { completeQuiz, skipQuiz, profile } = useProfile();
  const returning = profile.picks.length > 0;
  const [step, setStep] = useState(0); // 0 = topics, 1..n = pairs
  const [picks, setPicks] = useState<TopicId[]>(profile.picks);
  const [answers, setAnswers] = useState<(TopicId[] | null)[]>(() => PAIRS.map(() => null));
  const [images, setImages] = useState<Record<string, string>>({});

  useEffect(() => {
    const ctrl = new AbortController();
    fetchTileImages([...TOPICS.map((x) => x.tile), ...PAIRS.flatMap((p) => [p.img.a, p.img.b])], ctrl.signal)
      .then(setImages)
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  const left = Math.max(0, MIN_PICKS - picks.length);
  const pair = step > 0 ? PAIRS[step - 1] : null;

  const finish = (final: (TopicId[] | null)[]) =>
    completeQuiz(picks, final.filter((x): x is TopicId[] => !!x));

  const choose = (side: TopicId[]) => {
    const next = answers.map((a, i) => (i === step - 1 ? side : a));
    setAnswers(next);
    if (step === PAIRS.length) finish(next);
    else setStep(step + 1);
  };

  const tiles = useMemo(() => TOPICS, []);

  return (
    <div className="welcome">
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
            <button type="button" className="btn" onClick={step === 0 ? skipQuiz : () => finish(answers)}>
              {step === 0 ? (returning ? t("welcome.keep") : t("welcome.skip")) : t("welcome.skipRest")}
            </button>
          </div>
          <h1 className="page-title mt-8">{pair ? t("welcome.pairsTitle") : t("welcome.title")}</h1>
          <p className="mt-3 max-w-[48ch] text-lg text-muted">
            {pair ? t("welcome.pairsSubtitle") : t("welcome.subtitle")}
          </p>
          {pair && (
            <p className="mt-2 text-sm text-muted tnum">{t("welcome.step", { n: step, total: PAIRS.length })}</p>
          )}
        </header>

        {!pair ? (
          <>
            <ul className="tiles" role="group" aria-label={t("welcome.title")}>
              {tiles.map(({ id }) => {
                const on = picks.includes(id);
                const tile = TOPICS.find((x) => x.id === id)!.tile;
                const img = images[tile];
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
                      {img && <img src={img} alt="" loading="lazy" decoding="async" />}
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
            <div className="welcome-foot">
              <button
                type="button"
                className="btn btn-primary w-full sm:w-auto sm:min-w-56"
                disabled={left > 0}
                onClick={() => setStep(1)}
              >
                {left > 0 ? t("welcome.pickMore", { count: left }) : t("welcome.continue")}
              </button>
            </div>
          </>
        ) : (
          <div className="pair">
            {(["a", "b"] as const).map((side) => (
              <button
                key={`${pair.id}${side}`}
                type="button"
                className="pair-card"
                style={{ background: toneFor(`${pair.id}${side}`) }}
                onClick={() => choose(pair[side])}
              >
                {images[pair.img[side]] && (
                  <img src={images[pair.img[side]]} alt="" decoding="async" />
                )}
                <span className="pair-label">{t(`pairs.${pair.id}.${side}`)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
