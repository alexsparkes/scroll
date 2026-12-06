export const pageLink = (lang: string, title: string) => `/page?p=${encodeURIComponent(`${lang}:${title}`)}`;

export const tasteLink = (code: string) => `${window.location.origin}/mix?taste=${encodeURIComponent(code)}`;
