import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type * as MapLibre from "maplibre-gl";
import { getLanguage } from "@/lib/i18n";
import { recolor, SHIELDS } from "./mapColors";

/** The map's pieces are asked for through Tauri, so the page needs no permission to reach their
 *  server: `nyxs-map://tiles.openfreemap.org/…` stands for the same address over https. */
const PROTOCOL = "nyxs-map";
const HOST = "tiles.openfreemap.org";
/** OpenFreeMap: free, without a key or a limit, from OpenStreetMap's data. */
const STYLE = `https://${HOST}/styles/liberty`;

let loading: Promise<typeof MapLibre> | null = null;

export function loadMap(): Promise<typeof MapLibre> {
  loading ??= Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"), import("maplibre-gl/dist/maplibre-gl.css")]).then(
    ([lib, worker]) => {
      lib.setWorkerUrl(worker.default);
      lib.addProtocol(PROTOCOL, async ({ url, type }, stop) => {
        const res = await get(url.replace(`${PROTOCOL}://`, "https://"), stop.signal);
        return { data: type === "json" ? (JSON.parse(throughTauri(await res.text())) as object) : await res.arrayBuffer() };
      });
      return lib;
    },
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  if (new URL(url).host !== HOST) throw new Error("not a piece of the map");
  const res = await tauriFetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** Every address of the map's server in a style or a tile index, through the protocol above. */
const throughTauri = (json: string): string => json.replaceAll(`https://${HOST}/`, `${PROTOCOL}://${HOST}/`);

let base: Promise<MapLibre.StyleSpecification> | null = null;

/** The map's look for the theme on, with its names in the app's language. */
export async function mapStyle(): Promise<MapLibre.StyleSpecification> {
  base ??= get(STYLE)
    .then((r) => r.text())
    .then(
      (s) => JSON.parse(throughTauri(s)) as MapLibre.StyleSpecification,
      (e: unknown) => {
        base = null;
        throw e;
      },
    );
  return recolor(await base, document.documentElement.classList.contains("dark"), getLanguage().split("-")[0]);
}

interface Shield {
  data: ImageData;
  options: Partial<MapLibre.StyleImageMetadata>;
}

let shields: [string, Shield][] | null = null;

/** The signs behind the roads' numbers, stretched to fit each one. */
export function shieldImages(): [string, Shield][] {
  shields ??= Object.entries(SHIELDS).flatMap(([name, color]): [string, Shield][] => {
    const size = 24;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d");
    if (!ctx) return [];
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, 7);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(2, 2, size - 4, size - 4, 5);
    ctx.fill();
    const middle: [number, number][] = [[9, size - 9]];
    return [[name, { data: ctx.getImageData(0, 0, size, size), options: { pixelRatio: 2, stretchX: middle, stretchY: middle, content: [6, 4, size - 6, size - 4] } }]];
  });
  return shields;
}
