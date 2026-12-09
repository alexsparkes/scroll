import type { TFunction } from "i18next";
import { cleanHook, type Article } from "./wiki";
import { toneFor } from "./tone";
import { readerLink, shareArticle } from "./share";

const W = 1080;
const H = 1920;
const READY_MAX = 4;

const cache = new Map<string, Promise<File | null>>();
const ready = new Map<string, File>();

let cachedCanShareFiles: boolean | null = null;

export const canShareFiles = () => {
  if (cachedCanShareFiles !== null) return cachedCanShareFiles;
  try {
    cachedCanShareFiles =
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] });
  } catch {
    cachedCanShareFiles = false;
  }
  return cachedCanShareFiles;
};

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const cjk = /[぀-ヿ一-鿿]/.test(text);
  const tokens = cjk ? Array.from(text) : text.split(/(\s+)/);
  const lines: string[] = [];
  let line = "";
  for (const tok of tokens) {
    const test = line + tok;
    if (ctx.measureText(test).width > maxWidth && line.trim()) {
      lines.push(line.trim());
      line = tok.trimStart();
      if (lines.length === maxLines) break;
    } else line = test;
  }
  if (lines.length < maxLines && line.trim()) lines.push(line.trim());
  if (lines.length === maxLines && tokens.join("").length > lines.join(" ").length + 3) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.;:]*$/, "") + "…";
  }
  return lines;
}

async function render(article: Article): Promise<File | null> {
  let bmp: ImageBitmap | null = null;
  try {
    await Promise.all([
      document.fonts.load('96px "Instrument Serif"'),
      document.fonts.load('600 36px "Hanken Grotesk Variable"'),
      document.fonts.load('34px "Newsreader Variable"'),
    ]);
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = toneFor(article.title);
    ctx.fillRect(0, 0, W, H);

    if (article.image) {
      try {
        const res = await fetch(article.image.src, { mode: "cors" });
        if (res.ok) {
          bmp = await createImageBitmap(await res.blob());
          const scale = Math.max(W / bmp.width, H / bmp.height);
          const w = bmp.width * scale;
          const h = bmp.height * scale;
          ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
        }
      } catch {
        /* The tone ground still makes a good card. */
      }
    }

    const scrim = ctx.createLinearGradient(0, H * 0.25, 0, H);
    scrim.addColorStop(0, "rgba(10,8,6,0)");
    scrim.addColorStop(0.55, "rgba(10,8,6,0.72)");
    scrim.addColorStop(1, "rgba(10,8,6,0.92)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, H);

    const pad = 84;
    const maxW = W - pad * 2;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";

    // Footer includes the site domain so screenshots/Stories drive discovery back to Scroll.
    ctx.font = '600 32px "Hanken Grotesk Variable", system-ui, sans-serif';
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText("scroll.alexspark.es", pad, H - 96);
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.fillText("Wikipedia · CC BY-SA", W - pad, H - 96);
    ctx.textAlign = "left";

    let y = H - 210;
    const hook = cleanHook(article.extract);
    if (hook) {
      ctx.font = '36px "Newsreader Variable", Georgia, serif';
      const body = wrap(ctx, hook.split(/(?<=[.!?。])\s*/).slice(0, 2).join(" "), maxW, 5);
      y -= body.length * 52;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      body.forEach((l, i) => ctx.fillText(l, pad, y + (i + 1) * 52));
      y -= 36;
    }
    if (article.description) {
      ctx.font = '600 36px "Hanken Grotesk Variable", system-ui, sans-serif';
      const d = wrap(ctx, article.description, maxW, 2);
      y -= d.length * 50;
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      d.forEach((l, i) => ctx.fillText(l, pad, y + (i + 1) * 50));
      y -= 30;
    }
    ctx.font = '112px "Instrument Serif", Georgia, serif';
    const t = wrap(ctx, article.title, maxW, 3);
    y -= t.length * 112;
    ctx.fillStyle = "#fff";
    t.forEach((l, i) => ctx.fillText(l, pad, y + (i + 1) * 112));

    // JPEG 0.88 is ~6x smaller & faster to encode than 1080x1920 photographic PNG.
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) return null;
    const safeName = article.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "scroll";
    return new File([blob], `${safeName}.jpg`, { type: "image/jpeg" });
  } catch {
    return null;
  } finally {
    bmp?.close();
  }
}

/** Draw the card ahead of time so sharing happens inside the tap (iOS requires that). */
export function prepareCard(article: Article): Promise<File | null> {
  let hit = cache.get(article.id);
  if (!hit) {
    hit = render(article);
    cache.set(article.id, hit);
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

export function warmCard(article: Article) {
  if (!canShareFiles() || ready.has(article.id)) return;
  void prepareCard(article).then((f) => {
    if (!f) return;
    ready.delete(article.id);
    ready.set(article.id, f);
    if (ready.size > READY_MAX) ready.delete(ready.keys().next().value!);
  });
}

/** Share a picture of the plate where the browser can; otherwise fall back to the rich link. */
export async function shareCard(article: Article, t: TFunction, notify: (m: string) => void) {
  const file = ready.get(article.id);
  if (file && canShareFiles()) {
    try {
      await navigator.share({
        files: [file],
        title: article.title,
        text: `${article.title} — ${readerLink(article.lang, article.title)}`,
      });
      return;
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return;
    }
  }
  await shareArticle(article, t, notify);
}
