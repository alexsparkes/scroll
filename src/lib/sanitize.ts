/**
 * Turns Wikipedia's Parsoid HTML into something safe and pleasant to read in
 * the reader sheet: no scripts, styles or event handlers, no infoboxes or
 * citation noise, internal links rewired for in-app navigation, tables wrapped
 * so they can scroll on a phone.
 */

const REMOVE = [
  "style",
  "script",
  "link",
  "meta",
  "base",
  "noscript",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "svg",
  "math",
  "video",
  "audio",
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
const DROP_SECTIONS = new Set(
  [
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
  ]
);

const KEEP_ATTRS = new Set([
  "href", "src", "srcset", "alt", "width", "height", "colspan", "rowspan",
  "data-wiki", "target", "rel", "loading", "decoding", "lang", "dir", "scope",
]);

const NAMESPACE = /^(File|Image|Category|Special|Help|Template|Talk|Wikipedia|Portal|Draft|Module|User|Fichier|Catégorie|Archivo|Categoría|Datei|Kategorie|Arquivo|Categoria|ファイル|カテゴリ|特別):/i;

function fixUrl(url: string) {
  return url.startsWith("//") ? `https:${url}` : url;
}

export function prepareArticleHtml(raw: string): string {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  const root = doc.body;

  // Drop reference-like sections wholesale.
  root.querySelectorAll("section").forEach((section) => {
    const heading = section.querySelector(":scope > h2, :scope > h3, :scope > h4");
    const text = heading?.textContent?.trim().toLowerCase();
    if (text && DROP_SECTIONS.has(text)) section.remove();
  });

  root.querySelectorAll(REMOVE).forEach((el) => el.remove());

  // Links
  root.querySelectorAll("a").forEach((a) => {
    const href = a.getAttribute("href") ?? "";
    const rel = a.getAttribute("rel") ?? "";
    if (rel.includes("mw:WikiLink") || /^\.\/[^#]/.test(href) || /^\/wiki\/[^#]/.test(href)) {
      const target = decodeURIComponent(href.replace(/^\.\//, "").replace(/^\/wiki\//, "").split("#")[0]).replace(/_/g, " ");
      if (!target || NAMESPACE.test(target)) return unwrap(a);
      a.setAttribute("data-wiki", target);
      a.setAttribute("href", "#");
      return;
    }
    if (/^https?:\/\//.test(href) || href.startsWith("//")) {
      a.setAttribute("href", fixUrl(href));
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
      return;
    }
    // Anchors, namespace links, mailto, javascript: …
    unwrap(a);
  });

  // Images
  root.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    if (!src) return img.remove();
    img.setAttribute("src", fixUrl(src));
    const srcset = img.getAttribute("srcset");
    if (srcset) img.setAttribute("srcset", srcset.replace(/(^|,\s*)\/\//g, "$1https://"));
    img.setAttribute("loading", "lazy");
    img.setAttribute("decoding", "async");
  });

  // Strip everything we don't explicitly allow.
  root.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (!KEEP_ATTRS.has(attr.name)) el.removeAttribute(attr.name);
    }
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

  return root.innerHTML;
}

function unwrap(el: Element) {
  el.replaceWith(...Array.from(el.childNodes));
}
