import { useEffect, useRef, useState } from "react";
import type { Map as MapView, Marker } from "maplibre-gl";
import { useTranslations } from "@/lib/i18n";
import { loadMap, mapStyle } from "@/lib/rich/map";
import type { LngLat, Place } from "@/lib/rich/places";
import { useThemeVersion } from "@/lib/rich/themeVersion";
import { cn } from "@/lib/utils";

const PIN = "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-bg-300 text-[12px] font-semibold shadow-md transition-colors";
const PIN_OFF = ["bg-bg-0", "text-text-200"];
const PIN_ON = ["bg-accent", "text-white"];

/** The map of a places card, with a numbered pin per place. */
export function PlacesMap({ places, spots, active, onPick }: { places: Place[]; spots: (LngLat | null)[]; active: number; onPick: (i: number) => void }) {
  const t = useTranslations().richBlocks;
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  const [map, setMap] = useState<MapView | null>(null);
  const [failed, setFailed] = useState(false);
  const pins = useRef<(Marker | null)[]>([]);
  const theme = useThemeVersion();
  useEffect(() => {
    pick.current = onPick;
  });

  useEffect(() => {
    let alive = true;
    let made: MapView | null = null;
    Promise.all([loadMap(), mapStyle()]).then(
      ([lib, style]) => {
        if (!alive || !box.current) return;
        // The wheel scrolls the chat, not the map: its buttons and a double click zoom it.
        made = new lib.Map({ container: box.current, style, center: [0, 20], zoom: 1, attributionControl: { compact: true }, scrollZoom: false, dragRotate: false, pitchWithRotate: false });
        made.addControl(new lib.NavigationControl({ showCompass: false }), "top-left");
        setMap(made);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
      made?.remove();
    };
  }, []);

  // The theme changed: the same map in its new colours.
  const drawn = useRef(theme);
  useEffect(() => {
    if (!map || drawn.current === theme) return;
    drawn.current = theme;
    let alive = true;
    mapStyle().then((s) => alive && map.setStyle(s), () => undefined);
    return () => {
      alive = false;
    };
  }, [map, theme]);

  const key = spots.map((s) => (s ? `${s.lat},${s.lng}` : "")).join("|");
  useEffect(() => {
    if (!map || !key) return;
    let alive = true;
    let added: (Marker | null)[] = [];
    void loadMap().then((lib) => {
      if (!alive) return;
      const bounds = new lib.LngLatBounds();
      added = key.split("|").map((s, i) => {
        if (!s) return null;
        const [lat, lng] = s.split(",").map(Number);
        const el = document.createElement("button");
        el.type = "button";
        el.className = cn(PIN, PIN_OFF);
        el.textContent = String(i + 1);
        el.setAttribute("aria-label", places[i].name);
        el.addEventListener("click", () => pick.current(i));
        bounds.extend([lng, lat]);
        return new lib.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
      });
      pins.current = added;
      // More room below, where the map's credits take up to two lines.
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: { top: 48, left: 48, right: 48, bottom: 76 }, maxZoom: 15, animate: false });
    });
    return () => {
      alive = false;
      for (const m of added) m?.remove();
    };
  }, [map, key, places]);

  useEffect(() => {
    pins.current.forEach((m, i) => {
      const el = m?.getElement();
      if (!el) return;
      for (const c of PIN_ON) el.classList.toggle(c, i === active);
      for (const c of PIN_OFF) el.classList.toggle(c, i !== active);
      el.style.zIndex = i === active ? "1" : "";
    });
    const at = spots[active];
    if (map && at) map.easeTo({ center: [at.lng, at.lat], duration: 400 });
  }, [map, active, spots]);

  if (failed) return <div className="grid h-full place-items-center px-4 text-center text-[13px] text-text-400">{t.mapUnavailable}</div>;
  return <div ref={box} className="places-map h-full w-full" />;
}
