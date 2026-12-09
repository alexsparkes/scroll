import type { FeedResponse } from "./wiki";
import { isWikimediaUrl, preferredThumbWidth, resizeThumb, stripTags } from "./wiki";

/** Wikipedia's picture of the day, shaped for a plate. */
export interface PictureData {
  src: string;
  width: number;
  height: number;
  /** What the picture shows. */
  caption: string;
  artist?: string;
  /** The picture's own page on Wikimedia Commons. */
  url?: string;
}

export function pictureOfDay(feed: FeedResponse): PictureData | null {
  const p = feed.image;
  const src = p?.thumbnail?.source;
  if (!p || !src || !isWikimediaUrl(src)) return null;
  const caption =
    stripTags(p.description?.text ?? "").trim() ||
    p.title.replace(/^File:/, "").replace(/\.\w+$/, "").replace(/_/g, " ");
  return {
    src: resizeThumb(src, preferredThumbWidth()),
    width: p.thumbnail!.width,
    height: p.thumbnail!.height,
    caption,
    artist: p.artist?.text ? stripTags(p.artist.text).trim() : undefined,
    url: isWikimediaUrl(p.file_page) ? p.file_page : undefined,
  };
}
