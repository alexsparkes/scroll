import { useState } from "react";
import { resizeThumb, type Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

/** Square thumbnail; image-less articles get a tone and their initial. */
export function Thumb({ article, size }: { article: Pick<Article, "title" | "image">; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = {
    "--tone": toneFor(article.title),
    ...(size ? { width: size, height: size } : null),
  } as React.CSSProperties;
  const targetW = Math.max(160, (size ?? 84) * 2);
  const src = article.image ? resizeThumb(article.image.src, targetW) : undefined;
  return (
    <span className="thumb" style={style} aria-hidden="true">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="thumb-initial">{initialOf(article.title)}</span>
      )}
    </span>
  );
}
