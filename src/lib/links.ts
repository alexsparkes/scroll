export const pageLink = (lang: string, title: string) => `/page?p=${encodeURIComponent(`${lang}:${title}`)}`;

export const tasteLink = (code: string) => `${window.location.origin}/mix?taste=${encodeURIComponent(code)}`;

/** A collection as a link: name plus up to 30 `lang:Title` refs. */
export const listLink = (name: string, refs: string[]) =>
  `${window.location.origin}/saved?list=${encodeURIComponent(name.trim().slice(0, 40))}&items=${encodeURIComponent(refs.slice(0, 30).join("|"))}`;

/** A rabbit-hole trail (chain of articles explored in one reading session). */
export const trailLink = (refs: { lang: string; title: string }[]) =>
  `${window.location.origin}/trail?p=${encodeURIComponent(refs.slice(0, 12).map((r) => `${r.lang}:${r.title}`).join("|"))}`;

export const dailyLink = () => `${window.location.origin}/daily`;
