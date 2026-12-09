import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import type { PictureData } from "../lib/picture";

interface Props {
  picture: PictureData;
  index: number;
  active: boolean;
  near: boolean;
  first: boolean;
  last: boolean;
  onStep: (delta: number) => void;
}

/** Wikipedia's picture of the day as a full-bleed plate: look, then keep scrolling. */
export const PicturePlate = memo(function PicturePlate({ picture, index, active, near, first, last, onStep }: Props) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <section
      className="feed-item"
      data-index={index}
      data-active={active}
      aria-roledescription="slide"
      aria-label={t("picture.label")}
    >
      {near && (
        <>
          <article className="plate" style={{ "--tone": "oklch(0.28 0.02 70)" } as React.CSSProperties}>
            {!failed && (
              <img
                className="plate-img"
                src={picture.src}
                alt={picture.caption}
                width={picture.width}
                height={picture.height}
                decoding="async"
                crossOrigin="anonymous"
                onError={() => setFailed(true)}
                draggable={false}
              />
            )}
            <div className="plate-scrim" aria-hidden="true" />
            <div className="plate-meta">
              <span className="plate-chip plate-why">
                <Camera size={14} aria-hidden="true" />
                <span>{t("picture.label")}</span>
              </span>
              <span />
            </div>
            <div className="plate-body">
              <p className="plate-picture-caption rise" style={{ "--d": 0 } as React.CSSProperties}>
                {picture.caption}
              </p>
              {picture.artist && (
                <p className="plate-picture-credit rise" style={{ "--d": 1 } as React.CSSProperties}>
                  {picture.artist}
                </p>
              )}
              {picture.url && (
                <div className="hero-actions rise" style={{ "--d": 2 } as React.CSSProperties}>
                  <a className="btn" href={picture.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={16} aria-hidden="true" /> {t("picture.view")}
                  </a>
                </div>
              )}
            </div>
          </article>
          <div className="plate-actions">
            <button type="button" className="act act-step" aria-label={t("feed.previous")} disabled={first} onClick={() => onStep(-1)}>
              <span className="act-disc">
                <ChevronUp size={22} />
              </span>
            </button>
            <button type="button" className="act act-step" aria-label={t("feed.next")} disabled={last} onClick={() => onStep(1)}>
              <span className="act-disc">
                <ChevronDown size={22} />
              </span>
            </button>
          </div>
        </>
      )}
    </section>
  );
});
