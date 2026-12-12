/**
 * Share-preview card renderer: 1200x630 PNG, always the dark Scroll look.
 *
 * satori (JSX-ish tree -> SVG, text outlined with the bundled fonts) + resvg-wasm (SVG -> PNG).
 * Both are WebAssembly, loaded as pre-compiled modules (Workers forbid compiling wasm at runtime),
 * and `satori/standalone` is used because the default build base64-inlines its wasm and compiles it.
 *
 * ENABLED BY: the SHARE_CARDS=1 variable (default off); never enable it on the Workers Free plan.
 *
 * COST: a photo card takes roughly 0.4s of CPU, a photo-less one roughly 40ms (warm, V8; see the PR notes). That
 * is far beyond the Workers Free plan's 10ms CPU limit, so /api/card needs the Workers Paid plan (30s default).
 * On Free, uncached renders are killed by the platform (error 1102, not catchable here); cached ones still serve.
 *
 * This module is imported lazily (`import("./card")`) so requests that never render a card don't pay for it
 * and the input-validation path stays testable without a wasm-capable runtime.
 */
import satori, { init as initSatori, type Font } from "satori/standalone";
import { Resvg, initWasm as initResvg } from "@resvg/resvg-wasm";
import yogaWasm from "satori/yoga.wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import serifLatin from "@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff";
import serifLatinExt from "@fontsource/instrument-serif/files/instrument-serif-latin-ext-400-normal.woff";
import sans400 from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-400-normal.woff";
import sans400Ext from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-ext-400-normal.woff";
import sans600 from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-600-normal.woff";
import { hash } from "../src/lib/hash";

export const CARD_W = 1200;
export const CARD_H = 630;

export interface CardPhoto {
  /** `data:` URI of the (already validated, size-capped) raster photo. */
  uri: string;
}

export interface CardInput {
  title: string;
  /** One line of context (Wikipedia's short description, else the first sentence of the extract). */
  description: string;
  photo: CardPhoto | null;
  /** Scrim/ground logic is the same for every language; this only picks fallback fonts. */
  lang: string;
}

// Tokens from src/index.css (dark theme), converted from OKLCH to sRGB.
const BG = "#110e0b"; // --bg  oklch(0.165 0.008 70)
const INK = "#f4f0e7"; // --ink oklch(0.955 0.012 85)
const INK_2 = "#c9c3ba"; // --ink-2
const MUTED = "#a49d94"; // --muted
const SCRIM = "17, 14, 11"; // --bg as rgb, for translucent overlays

/** Deep grounds for photo-less cards: the in-app tones (moss, oxblood, ink blue, ochre, slate teal, umber) pulled dark. */
const GROUNDS = ["#1a2218", "#291512", "#141a27", "#292012", "#12201f", "#271c14"];

const PAD = 84; // same left margin as public/scroll-og.png
const LOGO = 56;
const TITLE_W = CARD_W - PAD * 2;

// public/scroll-logo.svg
const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none"><rect width="512" height="512" fill="#E8512A"/><path d="M332 176A76 76 0 1 0 256 252A76 76 0 1 1 180 328" transform="translate(0 4)" stroke="#F6F0E3" stroke-width="60"/></svg>';
const LOGO_URI = `data:image/svg+xml;base64,${btoa(LOGO_SVG)}`;

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  // Reset on failure so a transient error doesn't poison the isolate.
  ready ??= Promise.all([initSatori(yogaWasm), initResvg(resvgWasm)])
    .then(() => undefined)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

// satori picks ONE face per family name (by weight), so glyph fallback is done with a font-family stack of
// differently named faces: Latin first, then Latin Extended, then a CJK subset when the text needs one.
const SERIF = "Instrument Serif, Instrument Serif Ext, Serif CJK";
const SANS = "Hanken Grotesk, Hanken Grotesk Ext, Sans CJK";

const baseFonts: Font[] = [
  { name: "Instrument Serif", data: serifLatin, weight: 400, style: "normal" },
  { name: "Instrument Serif Ext", data: serifLatinExt, weight: 400, style: "normal" },
  { name: "Hanken Grotesk", data: sans400, weight: 400, style: "normal" },
  { name: "Hanken Grotesk", data: sans600, weight: 600, style: "normal" },
  { name: "Hanken Grotesk Ext", data: sans400Ext, weight: 400, style: "normal" },
];

// --- text fitting -------------------------------------------------------------------------------------------

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿＀-ﾟ]/;
const isWide = (ch: string) => CJK.test(ch);

/** Rough advance width in em for Instrument Serif (a narrow display face); CJK is full-width. */
function emWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (isWide(ch)) w += 1.0;
    else if (ch === " ") w += 0.22;
    else if (/[A-Z0-9]/.test(ch)) w += 0.5;
    else if (/[ilj.,;:'’|!]/.test(ch)) w += 0.22;
    else if (/[mwMW]/.test(ch)) w += 0.62;
    else w += 0.4;
  }
  return w;
}

/** Greedy wrap into lines no wider than `maxEm`; CJK can break anywhere, Latin only at spaces. */
function wrapCount(text: string, maxEm: number): number {
  let lines = 1;
  let cur = 0;
  const tokens = text.match(/[぀-ヿ㐀-䶿一-鿿豈-﫿＀-ﾟ]|\S+|\s+/g) ?? [];
  for (const tok of tokens) {
    const w = emWidth(tok);
    if (/^\s+$/.test(tok)) {
      cur += w;
      continue;
    }
    if (cur + w > maxEm && cur > 0) {
      lines++;
      cur = w;
    } else {
      cur += w;
    }
    // A single token wider than a line (very long word) wraps inside satori; count it.
    while (cur > maxEm) {
      lines++;
      cur -= maxEm;
    }
  }
  return lines;
}

/** Biggest size that fits: 2 lines for the large sizes, 3 for the smaller ones. */
function titleSize(title: string): { size: number; lines: number } {
  const ladder: [number, number][] = [
    [112, 2],
    [96, 2],
    [84, 2],
    [74, 3],
    [64, 3],
    [56, 3],
  ];
  for (const [size, maxLines] of ladder) {
    if (wrapCount(title, TITLE_W / size) <= maxLines) return { size, lines: maxLines };
  }
  return { size: 52, lines: 3 };
}

// --- tree ---------------------------------------------------------------------------------------------------

type Child = SNode | string | null | false;
interface SNode {
  type: string;
  props: Record<string, unknown>;
}
const h = (type: string, style: Record<string, unknown>, ...children: Child[]): SNode => {
  const kids = children.filter((c): c is SNode | string => c !== null && c !== false);
  return {
    type,
    props: { style: { display: "flex", ...style }, children: kids.length === 1 ? kids[0] : kids },
  };
};

function tree(input: CardInput): SNode {
  const { title, description, photo } = input;
  const { size, lines } = titleSize(title);
  const ground = GROUNDS[hash(title) % GROUNDS.length];

  const layers: Child[] = [];
  if (photo) {
    layers.push({
      type: "img",
      props: {
        src: photo.uri,
        width: CARD_W,
        height: CARD_H,
        style: { position: "absolute", left: 0, top: 0, width: CARD_W, height: CARD_H, objectFit: "cover" },
      },
    });
    // Legibility scrim only (see DESIGN.md: no decorative gradients): one vertical ramp, never lighter than
    // 0.4 so even a white photo sits well under the cream type, and nearly opaque under the title block.
    layers.push(
      h("div", {
        position: "absolute",
        left: 0,
        top: 0,
        width: CARD_W,
        height: CARD_H,
        backgroundImage: `linear-gradient(to bottom, rgba(${SCRIM}, 0.62) 0%, rgba(${SCRIM}, 0.5) 22%, rgba(${SCRIM}, 0.4) 42%, rgba(${SCRIM}, 0.62) 66%, rgba(${SCRIM}, 0.94) 100%)`,
      }),
    );
  }

  const header = h(
    "div",
    { position: "absolute", left: PAD, right: PAD, top: 72, alignItems: "center", justifyContent: "space-between" },
    h(
      "div",
      { alignItems: "center" },
      {
        type: "img",
        props: { src: LOGO_URI, width: LOGO, height: LOGO, style: { width: LOGO, height: LOGO, borderRadius: 14 } },
      },
      h(
        "div",
        { marginLeft: 20, fontFamily: SANS, fontWeight: 600, fontSize: 32, letterSpacing: -0.3, color: INK },
        "Scroll",
      ),
    ),
    h(
      "div",
      { fontFamily: SANS, fontWeight: 400, fontSize: 24, color: photo ? INK_2 : MUTED },
      "scroll.alexspark.es",
    ),
  );

  const body = h(
    "div",
    { position: "absolute", left: PAD, right: PAD, bottom: 72, flexDirection: "column" },
    h(
      "div",
      {
        fontFamily: SERIF,
        fontWeight: 400,
        fontSize: size,
        lineHeight: 1.04,
        letterSpacing: -size * 0.01,
        color: INK,
        lineClamp: lines,
        textWrap: "balance",
        width: TITLE_W,
        // Hard stop if the estimate above is off: the block can never grow into the header. The padding keeps
        // descenders (g, y, p) inside the clip box; the negative margin gives the space back to the layout.
        maxHeight: Math.ceil(size * 1.04 * (lines + 1) + size * 0.22),
        paddingBottom: Math.round(size * 0.22),
        marginBottom: -Math.round(size * 0.22),
        overflow: "hidden",
      },
      title,
    ),
    description
      ? h(
          "div",
          {
            marginTop: 22,
            fontFamily: SANS,
            fontWeight: 400,
            fontSize: 30,
            lineHeight: 1.3,
            color: photo ? INK_2 : MUTED,
            lineClamp: 1,
            width: TITLE_W,
          },
          description,
        )
      : null,
  );

  // No `overflow: hidden` on the root: satori turns it into a nested clip-path, and resvg then drops the lower part
  // of a tall photo (a portrait picture rendered as a band with a dark gap). Everything here is in-bounds anyway.
  return h(
    "div",
    { position: "relative", width: CARD_W, height: CARD_H, backgroundColor: photo ? BG : ground },
    ...layers,
    header,
    body,
  );
}

// --- fallback fonts (CJK and other scripts) -----------------------------------------------------------------

/**
 * Subset of a Google Fonts family containing only `text`, as TTF. The bundled faces are Latin; Japanese
 * (and other scripts) need glyphs from somewhere, and a full CJK font is megabytes. Returns null on any failure.
 */
async function googleFontSubset(family: string, weight: number, text: string): Promise<ArrayBuffer | null> {
  try {
    const chars = Array.from(new Set(Array.from(text))).join("");
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&text=${encodeURIComponent(chars)}`,
      { signal: AbortSignal.timeout(3000) },
    );
    if (!css.ok) return null;
    const m = /src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('truetype'\)/.exec(await css.text());
    if (!m) return null;
    const res = await fetch(m[1], { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength < 2_000_000 ? buf : null;
  } catch {
    return null;
  }
}

/** Scripts the bundled Latin fonts can't draw, as a Google Fonts family per satori language code. */
const FALLBACK_FAMILY: Record<string, string> = {
  "ja-JP": "Noto Sans JP",
  "ko-KR": "Noto Sans KR",
  "zh-CN": "Noto Sans SC",
  "zh-TW": "Noto Sans TC",
  "zh-HK": "Noto Sans HK",
  "th-TH": "Noto Sans Thai",
  "ar-AR": "Noto Sans Arabic",
  "he-IL": "Noto Sans Hebrew",
  "bn-IN": "Noto Sans Bengali",
  "ta-IN": "Noto Sans Tamil",
  "ml-IN": "Noto Sans Malayalam",
  "te-IN": "Noto Sans Telugu",
  kannada: "Noto Sans Kannada",
  devanagari: "Noto Sans Devanagari",
};

// --- public -------------------------------------------------------------------------------------------------

export class CardFontError extends Error {}

/**
 * Render the card. Throws on any failure (callers fall back to the static card).
 * CJK/other-script glyphs are fetched lazily, only when the text contains characters the Latin faces lack.
 */
export async function renderCard(input: CardInput): Promise<Uint8Array<ArrayBuffer>> {
  await init();
  const fonts = [...baseFonts];

  // CJK (we ship a Japanese edition): a matching serif for the title so it keeps its voice, a sans for the
  // one-line description. Each is a subset of just the characters used, a few KB.
  const titleCjk = CJK.test(input.title);
  const descCjk = CJK.test(input.description);
  if (titleCjk || descCjk) {
    const [serifJp, sansJp] = await Promise.all([
      titleCjk ? googleFontSubset("Noto Serif JP", 400, input.title) : null,
      descCjk || titleCjk ? googleFontSubset("Noto Sans JP", 400, input.description + input.title) : null,
    ]);
    if ((titleCjk && !serifJp && !sansJp) || (descCjk && !sansJp)) throw new CardFontError("CJK font unavailable");
    if (titleCjk) fonts.push({ name: "Serif CJK", data: (serifJp ?? sansJp)!, weight: 400, style: "normal" });
    if (sansJp) fonts.push({ name: "Sans CJK", data: sansJp, weight: 400, style: "normal" });
  }

  const svg = await satori(tree(input) as never, {
    width: CARD_W,
    height: CARD_H,
    fonts,
    // Anything still uncovered (Cyrillic, Greek, Thai, ...): satori asks per segment; emoji and symbols stay blank.
    loadAdditionalAsset: async (code, segment) => {
      if (code === "emoji" || code === "symbol") return [];
      const data = await googleFontSubset(FALLBACK_FAMILY[code] ?? "Noto Sans", 400, segment);
      return data ? [{ name: `Fallback ${code}`, data, weight: 400, style: "normal" as const }] : [];
    },
  });

  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: CARD_W } });
  const img = resvg.render();
  try {
    return img.asPng() as Uint8Array<ArrayBuffer>; // wasm-bindgen hands back a fresh copy
  } finally {
    img.free();
    resvg.free();
  }
}
