import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { useSaved } from "../state/saved";
import { useProfile } from "../state/profile";
import { useReader } from "../state/reader";
import { collectRefs, fetchWorld, formatYear, type WorldItem } from "../lib/yourWorld";
import { Thumb } from "../components/Thumb";

type Tab = "map" | "timeline";

/** Your world: everything you've saved or followed, on a map and in time. */
export default function World() {
  const { t } = useTranslation();
  const { saved } = useSaved();
  const { profile } = useProfile();
  const [tab, setTab] = useState<Tab>("map");
  const [result, setResult] = useState<{ key: string; items?: WorldItem[]; failed?: boolean } | null>(null);

  const refs = useMemo(
    () => collectRefs(saved, profile.following, profile.interests),
    [saved, profile.following, profile.interests]
  );
  const refKey = refs.map((r) => `${r.lang}:${r.title}`).join("|");

  useEffect(() => {
    if (refs.length === 0) return;
    const ctrl = new AbortController();
    fetchWorld(refs, ctrl.signal)
      .then((items) => setResult({ key: refKey, items }))
      .catch((e: Error) => {
        if (e.name !== "AbortError") setResult({ key: refKey, failed: true });
      });
    return () => ctrl.abort();
    // refKey is the stable form of refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refKey]);

  const matched = result?.key === refKey ? result : null;
  const failed = !!matched?.failed;
  const loading = refs.length > 0 && !matched;
  const shown = useMemo(() => (refs.length === 0 ? [] : (matched?.items ?? [])), [refs.length, matched]);
  const places = useMemo(() => shown.filter((i) => i.coords), [shown]);

  return (
    <div className="page">
      <header className="mb-8">
        <Link to="/discover" className="mb-5 inline-flex min-h-10 items-center gap-2 font-semibold text-muted hover:text-ink">
          <ArrowLeft size={18} aria-hidden="true" /> {t("pages.back")}
        </Link>
        <h1 className="page-title">{t("world.title")}</h1>
        <p className="mt-3 text-lg text-muted">{t("world.hint")}</p>
      </header>

      <div className="segmented mb-8" role="group" aria-label={t("world.title")}>
        {(["map", "timeline"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {t(`world.${k}`)}
          </button>
        ))}
      </div>

      {loading && (
        <div role="status" className="grid gap-3">
          <div className="skeleton h-[50dvh] w-full !rounded-[22px]" />
          <span className="sr-only">{t("world.loading")}</span>
        </div>
      )}
      {failed && <p className="text-ink-2">{t("search.error")}</p>}

      {!loading && !failed && tab === "map" && (
        <>
          {places.length === 0 ? (
            <p className="max-w-[52ch] text-lg text-muted">{t("world.emptyMap")}</p>
          ) : (
            <>
              <p className="mb-3 text-sm font-semibold text-muted tnum">{t("world.places", { count: places.length })}</p>
              <PlacesMap places={places} />
              <p className="mt-3 text-xs text-muted">{t("world.mapNote")}</p>
            </>
          )}
        </>
      )}

      {!loading && !failed && tab === "timeline" && <Timeline items={shown} />}
    </div>
  );
}

function PlacesMap({ places }: { places: WorldItem[] }) {
  const el = useRef<HTMLDivElement>(null);
  const { open } = useReader();
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const node = el.current;
    if (!node || places.length === 0) return;
    let dead = false;
    let cleanup = () => {};
    void (async () => {
      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");
      if (dead) return;
      const map = L.map(node, { worldCopyJump: true, zoomControl: true, attributionControl: true }).setView([25, 10], 2);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const pts: [number, number][] = [];
      for (const p of places) {
        const c = p.coords!;
        const icon = L.divIcon({
          className: "world-pin",
          html: "",
          iconSize: [42, 42],
          iconAnchor: [21, 21],
        });
        const marker = L.marker([c.lat, c.lon], { icon, title: p.title, keyboard: true }).addTo(map);
        const dot = marker.getElement();
        if (dot) {
          if (p.thumb) {
            const img = document.createElement("img");
            img.src = p.thumb;
            img.alt = "";
            img.crossOrigin = "anonymous";
            img.onerror = () => {
              img.remove();
              dot.textContent = p.title.slice(0, 1);
            };
            dot.appendChild(img);
          } else {
            dot.textContent = p.title.slice(0, 1);
          }
        }
        // Pass a DOM node with textContent (never a raw HTML string) to Leaflet bindTooltip.
        const tip = document.createElement("span");
        tip.textContent = p.title;
        marker.bindTooltip(tip, { direction: "top", offset: [0, -20] });
        marker.on("click", () => openRef.current({ lang: p.lang, title: p.title }));
        pts.push([c.lat, c.lon]);
      }
      if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 10 });
      else map.setView(pts[0], 8);
      cleanup = () => map.remove();
    })();
    return () => {
      dead = true;
      cleanup();
    };
  }, [places]);

  return <div ref={el} className="world-map" role="region" aria-label="Map" />;
}

function Timeline({ items }: { items: WorldItem[] }) {
  const { t } = useTranslation();
  const { open } = useReader();
  const dated = items.filter((i) => i.year !== undefined).sort((a, b) => a.year! - b.year!);
  const undated = items.filter((i) => i.year === undefined);

  if (items.length === 0) return <p className="max-w-[52ch] text-lg text-muted">{t("world.emptyTimeline")}</p>;

  const row = (i: WorldItem, label: string) => (
    <li key={`${i.lang}:${i.title}`} className="tl-row">
      <span className="tl-year tnum">{label}</span>
      <span className="tl-dot" aria-hidden="true" />
      <button type="button" className="row-open tl-card" lang={i.lang} onClick={() => open({ lang: i.lang, title: i.title })}>
        <Thumb article={{ title: i.title, image: i.thumb ? { src: i.thumb, width: 84, height: 84 } : undefined }} size={52} />
        <span className="min-w-0 flex-1">
          <span className="row-name block truncate font-display text-[1.375rem] leading-tight">{i.title}</span>
          {i.description && <span className="block truncate text-sm text-muted">{i.description}</span>}
        </span>
      </button>
    </li>
  );

  return (
    <>
      <ol className="tl m-0 list-none p-0">{dated.map((i) => row(i, formatYear(i.year!)))}</ol>
      {undated.length > 0 && (
        <>
          <h2 className="section-title mt-12 mb-3">{t("world.unknownYear")}</h2>
          <ol className="tl m-0 list-none p-0">{undated.map((i) => row(i, "·"))}</ol>
        </>
      )}
    </>
  );
}
