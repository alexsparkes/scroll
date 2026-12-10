import { useState } from "react";
import { resizeThumb, type Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

/** Square thumbnail; image-less articles get a tone and their initial. */
export function Thumb({ article, size }: { article: Pick<Article, "title" | "image">; size?: number }) {
  const targetW = Math.max(250, (size ?? 84) * 2);
  const primary = article.image ? resizeThumb(article.image.src, targetW) : undefined;
  const fallback = article.image?.fallbackSrc ?? (article.image && primary !== article.image.src ? article.image.src : undefined);
  const [state, setState] = useState<{ src: string; mode: "fallback" | "failed" } | null>(null);
  const src =
    primary && state?.src === primary
      ? state.mode === "fallback"
        ? fallback
        : undefined
      : primary;

  const style = {
    "--tone": toneFor(article.title),
    ...(size ? { width: size, height: size } : null),
  } as React.CSSProperties;

  return (
    <span className="thumb" style={style} aria-hidden="true">
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={() => {
            if (primary && src === primary && fallback && fallback !== primary) {
              setState({ src: primary, mode: "fallback" });
            } else if (primary) {
              setState({ src: primary, mode: "failed" });
            }
          }}
        />
      ) : (
        <span className="thumb-initial">{initialOf(article.title)}</span>
      )}
    </span>
  );
}
