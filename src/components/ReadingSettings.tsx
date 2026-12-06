import { useTranslation } from "react-i18next";
import { FONTS, SIZES, SPACINGS, setReading, useReading } from "../state/reading";

/** Typeface, size and spacing for reading. `compact` drops the sample and notes (used inside the reader). */
export function ReadingSettings({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const r = useReading();

  return (
    <div className="grid gap-6">
      {!compact && <p className="read-sample">{t("reading.sample")}</p>}

      <div>
        <h3 className="mb-3 text-sm font-bold tracking-wide text-muted">{t("reading.font")}</h3>
        <ul className={`m-0 grid list-none gap-2 p-0 ${compact ? "" : "sm:grid-cols-2"}`}>
          {FONTS.map((f) => (
            <li key={f}>
              <button type="button" className="font-choice" aria-pressed={r.font === f} onClick={() => setReading({ font: f })}>
                <span
                  className="text-[1.0625rem] font-semibold"
                  style={{
                    fontFamily:
                      f === "default"
                        ? '"Newsreader Variable", Georgia, serif'
                        : f === "sans"
                          ? "var(--font-sans)"
                          : f === "atkinson"
                            ? '"Atkinson Hyperlegible", var(--font-sans)'
                            : f === "lexend"
                              ? '"Lexend Variable", var(--font-sans)'
                              : '"OpenDyslexic", var(--font-sans)',
                  }}
                >
                  {t(`reading.fonts.${f}`)}
                </span>
                {!compact && <small>{t(`reading.fonts.${f}Note`)}</small>}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-bold tracking-wide text-muted">{t("reading.size")}</h3>
        <div className="segmented" role="group" aria-label={t("reading.size")}>
          {SIZES.map((s) => (
            <button key={s} type="button" aria-pressed={r.size === s} onClick={() => setReading({ size: s })}>
              {t(`reading.sizes.${s}`)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-bold tracking-wide text-muted">{t("reading.spacing")}</h3>
        <div className="segmented" role="group" aria-label={t("reading.spacing")}>
          {SPACINGS.map((s) => (
            <button key={s} type="button" aria-pressed={r.spacing === s} onClick={() => setReading({ spacing: s })}>
              {t(`reading.spacings.${s}`)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
