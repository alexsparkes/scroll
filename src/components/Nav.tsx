import { useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Bookmark, Compass, GalleryVerticalEnd, Search, SlidersHorizontal } from "lucide-react";
import { useSaved } from "../state/saved";
import { useSlidingIndicator } from "../lib/useSlidingIndicator";

export function Nav() {
  const { t } = useTranslation();
  const { saved } = useSaved();
  const { pathname } = useLocation();
  const listRef = useRef<HTMLUListElement>(null);
  useSlidingIndicator(listRef, '.nav-link[aria-current="page"]', pathname);
  const unread = saved.filter((a) => !a.read).length;

  const items = [
    { to: "/", label: t("nav.home"), icon: GalleryVerticalEnd, end: true },
    { to: "/discover", label: t("nav.discover"), icon: Compass },
    { to: "/search", label: t("nav.search"), icon: Search },
    { to: "/saved", label: t("nav.saved"), icon: Bookmark, badge: unread },
    { to: "/more", label: t("nav.more"), icon: SlidersHorizontal },
  ];

  return (
    <nav className="nav" aria-label={t("nav.label")}>
      <NavLink to="/" className="nav-brand" aria-label="Scroll" tabIndex={-1}>
        <img src="/scroll-logo.svg" alt="" width="44" height="44" />
      </NavLink>
      <ul className="nav-list" ref={listRef}>
        <li className="nav-indicator" aria-hidden="true" />
        {items.map(({ to, label, icon: Icon, end, badge }) => (
          <li key={to}>
            <NavLink to={to} end={end} className="nav-link">
              <span className="relative">
                <Icon size={24} strokeWidth={1.9} aria-hidden="true" />
                {badge ? (
                  <span
                    className="absolute -top-1 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] leading-none font-bold text-on-accent tnum"
                    aria-hidden="true"
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </span>
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
