#!/usr/bin/env node
/**
 * Builds a compact, high-craft static "Fascination Index" (`public/index/<lang>.json`)
 * of visually compelling, substantive Wikipedia articles pre-tagged with Scroll's 18
 * TopicIds so cold-start feeds render in <200ms with a 95% hit rate.
 *
 * Run locally: `node scripts/build-fascination-index.mjs`
 * Automated nightly/weekly via `.github/workflows/fascination-index.yml`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UA = "ScrollIndexBuilder/1.0 (https://scroll.alexspark.es; MIT)";

const TOPICS = [
  { id: "space", search: "space" },
  { id: "matter", search: "physics|chemistry" },
  { id: "life", search: "biology|earth-and-environment" },
  { id: "maths", search: "mathematics" },
  { id: "medicine", search: "medicine-and-health" },
  { id: "tech", search: "technology|computing|engineering" },
  { id: "history", search: "history" },
  { id: "war", search: "military-and-warfare" },
  { id: "politics", search: "politics-and-government|business-and-economics|society" },
  { id: "food", search: "food-and-drink" },
  { id: "words", search: "literature|linguistics" },
  { id: "music", search: "music" },
  { id: "screen", search: "films|television" },
  { id: "games", search: "video-games" },
  { id: "art", search: "visual-arts" },
  { id: "faith", search: "philosophy-and-religion" },
  { id: "sport", search: "sports" },
  { id: "places", search: "geographical" },
];

const POOR_IMG =
  /(\.svg(\.png)?(?:\?|$)|\/Flag_of_|\/Coat_of_arms|\/Blason_|\/Escudo_|\/Wappen_|\/Locator_map|\/Location_map|\/Blank_map|\/Map_of_.*_in_|\/Commons-logo|\/Wiki.*logo|\/Question_book|\/Ambox_|\/Symbol_)/i;

const INDEXY =
  /^(List of|Lists of|Index of|Outline of|Timeline of|Glossary of|Bibliography of|Filmography|Discography|Liste |Lista |Elenco |Anexo:|Cronologia |Cronología |Chronologie |Zeitleiste |Übersicht |Wikipedia|Portal:|Category:|一覧|年表|\d{3,4}( in |年|$)|\d{4}[–-]\d{2,4} )/i;

const SENSITIVE =
  /\b(pornograph\w*|erotic\w*|hentai|bdsm|fetishism|sex(ual)?\s+(act|position|toy|abuse|assault|offender|violence)|prostitut\w*|genital\w*|vulva|penis|scrotum|clitoris|masturbat\w*|orgasm|ejaculat\w*|incest|rape|pedophil\w*|paedophil\w*|suicide|self[- ]harm|autopsy|necros[ie]s|gangrene|decapitat\w*|beheading|lynching|torture|genocide|massacre|holocaust|serial\s+killer|mass\s+murder|school\s+shooting|terrorist\s+attack|carcinoma|melanoma|sarcoma|ulcer|lesion|abscess|amputat\w*|hemorrhage|haemorrhage|prolapse|parasitic\s+worm)\b/i;

function estimateMinutes(bytes, lang) {
  if (!bytes || bytes <= 0) return 0;
  if (lang === "ja") return Math.max(1, Math.round(((bytes / 3) * 0.6) / 500));
  return Math.max(1, Math.round((bytes * 0.55) / 6 / 230));
}

async function queryWiki(lang, params) {
  const qs = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    ...params,
  });
  const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs}`, {
    headers: { Accept: "application/json", "User-Agent": UA },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function acceptPage(p, lang, topic) {
  const extract = (p.extract ?? "").trim();
  const minChars = lang === "ja" ? 75 : 140;
  if (extract.length < minChars) return null;
  if ((p.length ?? 0) < 8000) return null; // Substantive, well-developed articles only
  if (INDEXY.test(p.title)) return null;
  const img = p.thumbnail;
  if (!img || img.width < 420 || img.height < 280) return null;
  const ratio = img.width / img.height;
  if (ratio > 2.8 || ratio < 0.38 || POOR_IMG.test(img.source)) return null;
  const sample = `${p.title} ${p.description ?? ""} ${extract.slice(0, 260)}`;
  if (SENSITIVE.test(sample)) return null;
  return {
    t: p.title,
    d: p.description || undefined,
    e: extract.slice(0, 420),
    i: [img.source, img.width, img.height],
    m: estimateMinutes(p.length, lang),
    k: topic,
  };
}

async function buildLang(lang, perTopic = 14) {
  const seen = new Set();
  const items = [];

  for (const topic of TOPICS) {
    // Prefer Featured/Good articles on enwiki, high-relevance substantive articles on all editions.
    const searches =
      lang === "en"
        ? [
            `articletopic:${topic.search} incategory:"Featured articles"`,
            `articletopic:${topic.search} incategory:"Good articles"`,
          ]
        : [`articletopic:${topic.search}`];

    let collected = 0;
    for (const gsrsearch of searches) {
      if (collected >= perTopic) break;
      try {
        const data = await queryWiki(lang, {
          generator: "search",
          gsrsearch,
          gsrnamespace: "0",
          gsrsort: "random",
          gsrlimit: "20",
          prop: "extracts|pageimages|description|info",
          exintro: "1",
          explaintext: "1",
          exsentences: "3",
          exlimit: "max",
          piprop: "thumbnail",
          pithumbsize: "960",
          pilimit: "max",
        });
        for (const p of data.query?.pages ?? []) {
          if (collected >= perTopic) break;
          if (seen.has(p.title)) continue;
          const item = acceptPage(p, lang, topic.id);
          if (item) {
            seen.add(p.title);
            items.push(item);
            collected++;
          }
        }
      } catch (err) {
        console.warn(`[${lang}/${topic.id}] skipped:`, err.message);
      }
      // Polite spacing between Wikimedia API calls.
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  return { v: 1, lang, generatedAt: new Date().toISOString().slice(0, 10), items };
}

async function main() {
  const langs = process.argv.slice(2);
  const targetLangs = langs.length > 0 ? langs : ["en"];
  const outDir = join(process.cwd(), "public", "index");
  mkdirSync(outDir, { recursive: true });

  for (const lang of targetLangs) {
    console.log(`Building fascination index for ${lang}…`);
    const payload = await buildLang(lang);
    const outPath = join(outDir, `${lang}.json`);
    writeFileSync(outPath, JSON.stringify(payload), "utf8");
    console.log(`✅ Wrote ${payload.items.length} curated gems to ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
