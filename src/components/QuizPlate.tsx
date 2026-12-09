import { memo } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Check, ChevronDown, CircleHelp, Flame, X } from "lucide-react";
import type { Quiz } from "../lib/quiz";
import type { Article } from "../lib/wiki";
import { toneFor } from "../lib/tone";

interface Props {
  entryKey: string;
  quiz: Quiz;
  index: number;
  active: boolean;
  near: boolean;
  /** Index of the option chosen, once answered. */
  answer?: number;
  quizStreak?: number;
  onAnswer: (key: string, i: number, correct: number) => void;
  onRead: (a: Article) => void;
  onStep: (delta: number) => void;
}

export const QuizPlate = memo(function QuizPlate({
  entryKey,
  quiz,
  index,
  active,
  near,
  answer,
  quizStreak = 0,
  onAnswer,
  onRead,
  onStep,
}: Props) {
  const { t } = useTranslation();
  const answered = answer !== undefined;
  const right = answered && answer === quiz.correct;
  const label = (o: string) => (quiz.kind === "truefalse" ? t(`quiz.${o}`) : o);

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
          <span className="plate-initial" aria-hidden="true">
            ?
          </span>
          <div className="plate-scrim" aria-hidden="true" />
          <div className="plate-meta">
            <span className="plate-chip plate-why">
              <CircleHelp size={14} aria-hidden="true" />
              <span>{t(`quiz.${quiz.kind}`)}</span>
            </span>
            {quizStreak >= 2 ? (
              <span className="plate-chip plate-why tnum">
                <Flame size={14} aria-hidden="true" />
                <span>{t("quiz.combo", { count: quizStreak })}</span>
              </span>
            ) : (
              <span />
            )}
          </div>
          <div className="plate-body quiz-body">
            <h2
              className="quiz-prompt rise"
              data-len={quiz.prompt.length > 110 ? "long" : quiz.prompt.length > 60 ? "mid" : "short"}
              style={{ "--d": 0 } as React.CSSProperties}
              lang={quiz.lang}
            >
              {quiz.kind === "first"
                ? t("quiz.firstPrompt")
                : quiz.kind === "blank" || quiz.kind === "hook"
                  ? quiz.prompt
                  : `“${quiz.prompt}”`}
            </h2>
            <ul className="quiz-options rise" style={{ "--d": 1 } as React.CSSProperties}>
              {quiz.options.map((o, i) => {
                const state = !answered ? "idle" : i === quiz.correct ? "right" : i === answer ? "wrong" : "dim";
                return (
                  <li key={i}>
                    <button
                      type="button"
                      className="quiz-opt"
                      data-state={state}
                      disabled={answered}
                      lang={quiz.lang}
                      onClick={() => {
                        navigator.vibrate?.(i === quiz.correct ? 12 : 24);
                        onAnswer(entryKey, i, quiz.correct);
                      }}
                    >
                      <span className="quiz-key" aria-hidden="true">
                        {state === "right" ? (
                          <Check size={16} strokeWidth={3} />
                        ) : state === "wrong" ? (
                          <X size={16} strokeWidth={3} />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <span>{label(o)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="quiz-result" aria-live="polite">
              {answered && (
                <>
                  <p className="quiz-verdict">
                    {right ? t("quiz.right") : t("quiz.wrong", { answer: label(quiz.options[quiz.correct]) })}
                  </p>
                  {!right && quiz.reveal && <p className="quiz-reveal">{t("quiz.actually", { fact: quiz.reveal })}</p>}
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
