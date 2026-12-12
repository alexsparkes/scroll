import DOMPurify from "dompurify";

/**
 * Turns Wikipedia's Parsoid HTML into something safe and pleasant to read in
 * the reader sheet: strict DOMPurify allowlist, Wikimedia-only image hosts,
 * no infoboxes or citation noise, internal links rewired for in-app
 * navigation, tables wrapped so they can scroll on a phone.
 */

const REMOVE = [
  "[hidden]",
  ".mw-editsection",
  ".noprint",
  ".mw-empty-elt",
  ".infobox",
  ".infobox_v2",
  ".navbox",
  ".vertical-navbox",
  ".sidebar",
  ".metadata",
  ".ambox",
  ".sistersitebox",
  ".portal",
  ".shortdescription",
  ".hatnote",
  ".dablink",
  ".rellink",
  ".mw-references-wrap",
  ".reflist",
  ".refbegin",
  "ol.references",
  "sup.mw-ref",
  "sup.reference",
  "[typeof~='mw:Error']",
  "[role='navigation']",
].join(",");

/** Headings (lower-cased) of sections that are noise on a phone, per language. */
const DROP_SECTIONS = new Set([
  // en
  "references", "notes", "footnotes", "citations", "external links", "see also",
  "further reading", "bibliography", "sources", "notes and references",
  // es
  "referencias", "notas", "enlaces externos", "véase también", "bibliografía", "fuentes",
  // fr
  "références", "notes et références", "liens externes", "voir aussi", "bibliographie", "sources",
  // de
  "einzelnachweise", "weblinks", "literatur", "siehe auch", "anmerkungen", "fußnoten", "quellen",
  // pt
  "referências", "ligações externas", "ver também", "bibliografia", "notas", "ligações",
  // it
  "note", "collegamenti esterni", "voci correlate", "riferimenti", "bibliografia", "altri progetti",
  // ja
  "脚注", "注釈", "関連項目", "外部リンク", "参考文献", "出典", "参照", "注",
]);

const ALLOWED_TAGS = [
  "section", "article", "div", "p", "br", "hr",
  "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "dl", "dt", "dd",
  "blockquote", "pre", "code", "q", "cite",
  "a", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup", "abbr", "span", "time", "ruby", "rt", "rp",
  "figure", "figcaption", "img",
  "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "colgroup", "col",
];

const ALLOWED_ATTR = [
  "href", "src", "srcset", "alt", "width", "height", "colspan", "rowspan",
  "data-wiki", "data-table", "target", "rel", "loading", "decoding", "crossorigin", "lang", "dir", "scope",
];

const NAMESPACE =
  /^(File|Image|Category|Special|Help|Template|Talk|Wikipedia|Portal|Draft|Module|User|Media|TimedText|Book|Fichier|Catégorie|Spécial|Utilisateur|Discussion|Archivo|Categoría|Especial|Usuario|Discusión|Datei|Kategorie|Spezial|Benutzer|Diskussion|Arquivo|Categoria|Usuário|Discussão|Utente|Discussione|ファイル|カテゴリ|特別|利用者|ノート):/i;

const ALLOWED_IMG_ORIGIN = /^https:\/\/((?:upload|thumb)\.wikimedia\.org\/|[a-z]{2}\.wikipedia\.org\/static\/)/i;

function fixUrl(url: string) {
  const trimmed = url.trim();
  return trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
}

function safeDecode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function isAllowedImageUrl(url: string): boolean {
  return ALLOWED_IMG_ORIGIN.test(url);
}

function cleanSrcset(srcset: string): string | null {
  const parts = srcset
    .split(",")
    .map((entry) => {
      const trimmed = entry.trim();
      if (!trimmed) return null;
      const [rawUrl, descriptor] = trimmed.split(/\s+/, 2);
      const fixed = fixUrl(rawUrl);
      if (!isAllowedImageUrl(fixed)) return null;
      return descriptor ? `${fixed} ${descriptor}` : fixed;
    })
    .filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(", ") : null;
}

export function prepareArticleHtml(raw: string): string {
  // Strip Parsoid's `<base href="//en.wikipedia.org/wiki/">` before parsing so
  // DOMParser never triggers a CSP `base-uri 'self'` violation in Chromium.
  const doc = new DOMParser().parseFromString(raw.replace(/<base\b[^>]*>/gi, ""), "text/html");
  const root = doc.body;

  // Drop reference-like sections wholesale before sanitizing.
  root.querySelectorAll("section").forEach((section) => {
    const heading = section.querySelector(":scope > h2, :scope > h3, :scope > h4");
    const text = heading?.textContent?.trim().toLowerCase();
    if (text && DROP_SECTIONS.has(text)) section.remove();
  });

  root.querySelectorAll(REMOVE).forEach((el) => el.remove());

  // Rewire links before DOMPurify strips unknown attributes (like Parsoid `rel="mw:WikiLink"`).
  root.querySelectorAll("a").forEach((a) => {
    const href = (a.getAttribute("href") ?? "").trim();
    const rel = a.getAttribute("rel") ?? "";
    if (rel.includes("mw:WikiLink") || /^\.\/[^#]/.test(href) || /^\/wiki\/[^#]/.test(href)) {
      const cleaned = href.replace(/^\.\//, "").replace(/^\/wiki\//, "").split("#")[0];
      const decoded = safeDecode(cleaned);
      const target = decoded?.replace(/_/g, " ").trim();
      if (!target || target === "." || target === ".." || target.includes("|") || NAMESPACE.test(target)) {
        return unwrap(a);
      }
      a.setAttribute("data-wiki", target);
      a.setAttribute("href", "#");
      a.removeAttribute("rel");
      a.removeAttribute("target");
      return;
    }
    const fixed = fixUrl(href);
    if (/^https?:\/\//i.test(fixed)) {
      a.setAttribute("href", fixed);
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
      return;
    }
    // Anchors, namespace links, mailto, javascript:, data:, etc.
    unwrap(a);
  });

  // Restrict images strictly to HTTPS Wikimedia hosts and mark CORS-safe for SW caching.
  root.querySelectorAll("img").forEach((img) => {
    const rawSrc = img.getAttribute("src");
    if (!rawSrc) return img.remove();
    const src = fixUrl(rawSrc);
    if (!isAllowedImageUrl(src)) return img.remove();
    img.setAttribute("src", src);
    const srcset = img.getAttribute("srcset");
    if (srcset) {
      const safeSet = cleanSrcset(srcset);
      if (safeSet) img.setAttribute("srcset", safeSet);
      else img.removeAttribute("srcset");
    }
    img.setAttribute("loading", "lazy");
    img.setAttribute("decoding", "async");
    img.setAttribute("crossorigin", "anonymous");
  });

  // Tables scroll sideways instead of breaking the layout.
  root.querySelectorAll("table").forEach((table) => {
    const wrap = doc.createElement("div");
    wrap.setAttribute("data-table", "");
    table.replaceWith(wrap);
    wrap.appendChild(table);
  });

  // Empty containers left behind by the removals.
  root.querySelectorAll("section, p, div, ul, ol, figure").forEach((el) => {
    if (!el.textContent?.trim() && !el.querySelector("img, table")) el.remove();
  });

  // Final authoritative allowlist sanitization via DOMPurify.
  return DOMPurify.sanitize(root.innerHTML, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https:\/\/|http:\/\/|#)/i,
    // `data-wiki` holds an article title, not a URL. DOMPurify checks every other attribute's value against
    // ALLOWED_URI_REGEXP, so without this it silently strips the title and every internal link goes dead.
    ADD_URI_SAFE_ATTR: ["data-wiki"],
  });
}

function unwrap(el: Element) {
  el.replaceWith(...Array.from(el.childNodes));
}
