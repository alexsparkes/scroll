import { memo } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Check, ChevronDown, X } from "lucide-react";
import type { Quiz } from "../lib/quiz";
import type { Article } from "../lib/wiki";
import { toneFor } from "../lib/tone";

interface Props {
  quiz: Quiz;
  index: number;
  active: boolean;
  near: boolean;
  /** Index of the option chosen, once answered. */
  answer?: number;
  onAnswer: (i: number) => void;
  onRead: (a: Article) => void;
  onStep: (delta: number) => void;
}

export const QuizPlate = memo(function QuizPlate({ quiz, index, active, near, answer, onAnswer, onRead, onStep }: Props) {
  const { t } = useTranslation();
  const answered = answer !== undefined;
  const right = answered && answer === quiz.correct;

  return (
    <section
      className="feed-item"
      data-index={index}
      data-active={active}
      aria-roledescription="slide"
      aria-label={t("quiz.label")}
    >
      {near && (
        <article className="plate quiz" style={{ "--tone": toneFor(quiz.target.title) } as React.CSSProperties}>
          <div className="plate-body quiz-body">
            <h2 className="quiz-q rise" style={{ "--d": 0 } as React.CSSProperties}>
              {quiz.kind === "which" ? t("quiz.which") : t("quiz.blank")}
            </h2>
            <p className="quiz-prompt rise" style={{ "--d": 1 } as React.CSSProperties} lang={quiz.lang}>
              {quiz.kind === "which" ? `“${quiz.prompt}”` : quiz.prompt}
            </p>
            <ul className="quiz-options rise" style={{ "--d": 2 } as React.CSSProperties}>
              {quiz.options.map((o, i) => {
                const state = !answered ? "idle" : i === quiz.correct ? "right" : i === answer ? "wrong" : "dim";
                return (
                  <li key={o}>
                    <button
                      type="button"
                      className="quiz-opt"
                      data-state={state}
                      disabled={answered}
                      lang={quiz.lang}
                      onClick={() => onAnswer(i)}
                    >
                      <span>{o}</span>
                      {state === "right" && <Check size={20} strokeWidth={2.6} aria-hidden="true" />}
                      {state === "wrong" && <X size={20} strokeWidth={2.6} aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="quiz-result" aria-live="polite">
              {answered && (
                <>
                  <p className="quiz-verdict">
                    {right ? t("quiz.right") : t("quiz.wrong", { answer: quiz.options[quiz.correct] })}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="btn" onClick={() => onRead(quiz.target)}>
                      <BookOpen size={16} aria-hidden="true" /> {t("quiz.learn", { title: quiz.target.title })}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => onStep(1)}>
                      {t("quiz.next")} <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </article>
      )}
    </section>
  );
});
