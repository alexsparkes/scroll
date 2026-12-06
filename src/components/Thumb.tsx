import { useState } from "react";
import type { Article } from "../lib/wiki";
import { initialOf, toneFor } from "../lib/tone";

/** Square thumbnail; image-less articles get a tone and their initial. */
export function Thumb({ article, size }: { article: Pick<Article, "title" | "image">; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = {
    "--tone": toneFor(article.title),
    ...(size ? { width: size, height: size } : null),
  } as React.CSSProperties;
  return (
    <span className="thumb" style={style} aria-hidden="true">
      {article.image && !failed ? (
        <img src={article.image.src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span className="thumb-initial">{initialOf(article.title)}</span>
      )}
    </span>
  );
}
