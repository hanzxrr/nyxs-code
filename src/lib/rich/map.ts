import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type * as MapLibre from "maplibre-gl";

/** The map's pieces are asked for through Tauri, so the page needs no permission to reach their
 *  server: `nyxs-map://tiles.openfreemap.org/…` stands for the same address over https. */
const PROTOCOL = "nyxs-map";
const HOST = "tiles.openfreemap.org";
/** OpenFreeMap: free, without a key or a limit, from OpenStreetMap's data. */
const STYLES = { light: `https://${HOST}/styles/positron`, dark: `https://${HOST}/styles/dark` };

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

const styles = new Map<string, Promise<MapLibre.StyleSpecification>>();

/** The map's look for the theme on. */
export function mapStyle(): Promise<MapLibre.StyleSpecification> {
  const url = document.documentElement.classList.contains("dark") ? STYLES.dark : STYLES.light;
  let style = styles.get(url);
  if (!style) {
    style = get(url)
      .then((r) => r.text())
      .then((s) => JSON.parse(throughTauri(s)) as MapLibre.StyleSpecification);
    style.catch(() => styles.delete(url));
    styles.set(url, style);
  }
  return style;
}
