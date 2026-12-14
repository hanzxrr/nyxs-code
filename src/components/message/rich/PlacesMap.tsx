import { useEffect, useRef, useState } from "react";
import type { Map as MapView, Marker } from "maplibre-gl";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { openChatLink } from "@/lib/openExternal";
import { loadMap, mapStyle, shieldImages } from "@/lib/rich/map";
import type { LngLat, Place } from "@/lib/rich/places";
import { useThemeVersion } from "@/lib/rich/themeVersion";
import { cn } from "@/lib/utils";

interface Props {
  places: Place[];
  spots: (LngLat | null)[];
  active: number;
  onPick: (i: number) => void;
  /** Opened large: the wheel zooms it. In the chat the wheel scrolls the conversation. */
  large?: boolean;
  /** How many pixels of its right side the list covers. */
  panel: number;
}

/** The map of a places card, with a pin per place: its rating when they all have one, else its
 *  number in the list. */
export function PlacesMap({ places, spots, active, onPick, large = false, panel }: Props) {
  const t = useTranslations().richBlocks;
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  const [map, setMap] = useState<MapView | null>(null);
  const [drawn, setDrawn] = useState(false);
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
        const view = new lib.Map({ container: box.current, style, center: [0, 20], zoom: 1, attributionControl: { compact: false }, scrollZoom: large, dragRotate: false, pitchWithRotate: false });
        made = view;
        view.addControl(new lib.NavigationControl({ showCompass: false }), "bottom-left");
        view.on("styledata", () => {
          for (const [name, image] of shieldImages()) if (!view.hasImage(name)) view.addImage(name, image.data, image.options);
        });
        view.once("load", () => alive && setDrawn(true));
        setMap(view);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
      made?.remove();
    };
  }, [large]);

  // The theme changed: the same map in its new colours.
  const shown = useRef(theme);
  useEffect(() => {
    if (!map || shown.current === theme) return;
    shown.current = theme;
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
    const rated = places.every((p) => p.rating);
    const stars = new Intl.NumberFormat(getLanguage(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    void loadMap().then((lib) => {
      if (!alive) return;
      const bounds = new lib.LngLatBounds();
      added = key.split("|").map((s, i) => {
        if (!s) return null;
        const [lat, lng] = s.split(",").map(Number);
        const el = document.createElement("button");
        el.type = "button";
        el.className = "places-pin";
        el.textContent = rated ? stars.format(places[i].rating!) : String(i + 1);
        el.setAttribute("aria-label", places[i].name);
        el.addEventListener("click", () => pick.current(i));
        bounds.extend([lng, lat]);
        return new lib.Marker({ element: el, anchor: "bottom", offset: [0, -6] }).setLngLat([lng, lat]).addTo(map);
      });
      pins.current = added;
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: { top: 64, left: 48, right: 48 + panel, bottom: 48 }, maxZoom: 14.5, animate: false });
    });
    return () => {
      alive = false;
      for (const m of added) m?.remove();
    };
  }, [map, key, places, panel]);

  useEffect(() => {
    pins.current.forEach((m, i) => m?.getElement().toggleAttribute("data-active", i === active));
    const at = spots[active];
    if (map && at) map.easeTo({ center: [at.lng, at.lat], offset: [-panel / 2, 0], duration: 400 });
  }, [map, active, spots, panel]);

  if (failed) return <div className="grid h-full place-items-center bg-bg-200 px-4 text-center text-[13px] text-text-400">{t.mapUnavailable}</div>;
  return (
    <div
      className="relative h-full w-full"
      onClickCapture={(e) => {
        // The map's credits are links of its own making.
        const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
        if (!link) return;
        e.preventDefault();
        openChatLink(link.href);
      }}
    >
      <div ref={box} className={cn("places-map h-full w-full transition-opacity duration-500", drawn ? "opacity-100" : "opacity-0")} />
      {!drawn && <span className="bone absolute inset-0" />}
    </div>
  );
}
