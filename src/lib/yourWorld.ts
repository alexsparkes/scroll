import { action, isLang, type LangCode } from "./wiki";
import type { Interest } from "./profile";
import type { SavedArticle } from "../state/saved";

export interface WorldRef {
  lang: LangCode;
  title: string;
}

/** Everything you've saved or followed or lingered on, newest first, capped. */
export function collectRefs(saved: SavedArticle[], following: Interest[], interests: Interest[]): WorldRef[] {
  const out: WorldRef[] = [];
  const seen = new Set<string>();
  const add = (lang: string, title: string) => {
    const key = `${lang}:${title}`;
    if (!isLang(lang) || seen.has(key)) return;
    seen.add(key);
    out.push({ lang, title });
  };
  [...saved].sort((a, b) => b.savedAt - a.savedAt).forEach((a) => add(a.lang, a.title));
  following.forEach((f) => add(f.lang, f.title));
  interests.forEach((i) => add(i.lang, i.title));
  return out.slice(0, 120);
}

export interface WorldItem extends WorldRef {
  extract: string;
  description?: string;
  thumb?: string;
  coords?: { lat: number; lon: number };
  /** Year the article is mostly about (negative = BC), when its opening gives one. */
  year?: number;
}

interface Raw {
  title: string;
  missing?: boolean;
  extract?: string;
  description?: string;
  thumbnail?: { source: string };
  coordinates?: { lat: number; lon: number }[];
}

const YEAR = /(?<![\d,.])(1[0-9]{3}|20[0-2][0-9]|[1-9][0-9]{2})(?![\d])/;
const BC = /(?<![\d,.])([1-9][0-9]{0,3})\s*(?:BC|BCE|B\.C\.)(?!\w)/i;

/** The year an article is about, taken from its first two sentences. */
export function yearOf(extract: string): number | undefined {
  const lead = extract.split(/(?<=[.!?。])\s*/).slice(0, 2).join(" ");
  const bc = lead.match(BC);
  if (bc) return -Number(bc[1]);
  const ad = lead.match(YEAR);
  // Three-digit numbers are only believed with an "AD" or in a year-shaped position.
  if (ad && (ad[1].length === 4 || /\bAD\b|\bCE\b|\bin\s+\d{3}\b|\(\s*\d{3}/i.test(lead))) return Number(ad[1]);
  return undefined;
}

const CHUNK = 20; // the extracts API caps at 20 pages per request

/** Coordinates, picture and opening text for each ref, a few requests per language. */
export async function fetchWorld(refs: WorldRef[], signal?: AbortSignal): Promise<WorldItem[]> {
  const byLang = new Map<LangCode, WorldRef[]>();
  for (const r of refs) byLang.set(r.lang, [...(byLang.get(r.lang) ?? []), r]);

  const jobs: Promise<WorldItem[]>[] = [];
  for (const [lang, list] of byLang) {
    for (let i = 0; i < list.length; i += CHUNK) {
      const slice = list.slice(i, i + CHUNK);
      jobs.push(
        action<{ query?: { pages?: Raw[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } }>(
          lang,
          {
            titles: slice.map((r) => r.title).join("|"),
            redirects: 1,
            prop: "coordinates|extracts|pageimages|description",
            colimit: "max",
            coprimary: "primary",
            exintro: 1,
            explaintext: 1,
            exsentences: 3,
            exlimit: "max",
            piprop: "thumbnail",
            pithumbsize: 250,
            pilimit: "max",
          },
          signal
        ).then((data) =>
          (data.query?.pages ?? [])
            .filter((p) => !p.missing)
            .map((p): WorldItem => {
              const c = p.coordinates?.[0];
              const extract = p.extract ?? "";
              return {
                lang,
                title: p.title,
                extract,
                description: p.description,
                thumb: p.thumbnail?.source,
                coords: c ? { lat: c.lat, lon: c.lon } : undefined,
                year: yearOf(extract),
              };
            })
        )
      );
    }
  }
  const settled = await Promise.allSettled(jobs);
  if (settled.length > 0 && settled.every((s) => s.status === "rejected")) throw (settled[0] as PromiseRejectedResult).reason;
  return settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
}

/** "1815", "300 BC" */
export function formatYear(year: number): string {
  return year < 0 ? `${-year} BC` : String(year);
}
