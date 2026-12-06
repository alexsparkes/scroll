import { useEffect, useState } from "react";
import { fetchTileImages } from "./discovery";
import { TOPICS } from "./topics";

let cache: Record<string, string> | null = null;
let pending: Promise<Record<string, string>> | null = null;

function load() {
  pending ??= fetchTileImages(TOPICS.map((t) => t.tile))
    .then((r) => (cache = r))
    .catch(() => {
      pending = null;
      return {};
    });
  return pending;
}

/** Wikipedia pictures for the 18 topics (tile title → image URL), fetched once per session. */
export function useTopicImages(): Record<string, string> {
  const [images, setImages] = useState<Record<string, string>>(cache ?? {});
  useEffect(() => {
    if (cache) return;
    let live = true;
    void load().then((r) => live && setImages(r));
    return () => {
      live = false;
    };
  }, []);
  return images;
}

/** Image for one topic id, if it has loaded. */
export function topicImage(images: Record<string, string>, topic: string): string | undefined {
  const tile = TOPICS.find((t) => t.id === topic)?.tile;
  return tile ? images[tile] : undefined;
}
