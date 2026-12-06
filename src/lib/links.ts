export const pageLink = (lang: string, title: string) => `/page?p=${encodeURIComponent(`${lang}:${title}`)}`;

export const tasteLink = (code: string) => `${window.location.origin}/mix?taste=${encodeURIComponent(code)}`;

/** A collection as a link: name plus up to 30 `lang:Title` refs. */
export const listLink = (name: string, refs: string[]) =>
  `${window.location.origin}/saved?list=${encodeURIComponent(name)}&items=${encodeURIComponent(refs.slice(0, 30).join("|"))}`;
