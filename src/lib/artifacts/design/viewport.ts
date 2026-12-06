// The canvas's view: where it's scrolled to and its zoom, as in Claude's editor (1–800 %, the wheel
// scrolls, Ctrl+wheel or a pinch zooms around the pointer, + and − step, Fit frames the artboards).

export interface View {
  x: number;
  y: number;
  zoom: number;
}

/** The zoom menu's presets. */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;
/** The stops of Zoom in / Zoom out (Ctrl + and −). */
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 8;

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Zooms to `zoom` keeping the canvas point under (px, py) (screen, relative to the canvas) still. */
export function zoomAt(view: View, zoom: number, px: number, py: number): View {
  const z = clampZoom(zoom);
  const cx = (px - view.x) / view.zoom;
  const cy = (py - view.y) / view.zoom;
  return { zoom: z, x: px - cx * z, y: py - cy * z };
}

/** The next stop in or out from the current zoom. */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return STEPS.find((s) => s > zoom + 1e-4) ?? MAX_ZOOM;
  return [...STEPS].reverse().find((s) => s < zoom - 1e-4) ?? MIN_ZOOM;
}

/** The zoom of a wheel event with Ctrl (or a trackpad pinch). */
export const wheelZoom = (zoom: number, deltaY: number) => clampZoom(zoom * Math.min(1.25, Math.max(0.8, Math.exp(-deltaY * 0.01))));

/** The view that shows the box `b` (canvas units) whole in a `w`×`h` area: 48 px around it, never
 *  above 200 %. */
export function fitView(b: { x: number; y: number; w: number; h: number }, w: number, h: number, margin = 48, maxZoom = 2): View {
  const zoom = clampZoom(Math.min(maxZoom, (w - margin * 2) / Math.max(1, b.w), (h - margin * 2) / Math.max(1, b.h)));
  return { zoom, x: (w - b.w * zoom) / 2 - b.x * zoom, y: (h - b.h * zoom) / 2 - b.y * zoom };
}

/** A screen point (relative to the canvas) in canvas units. */
export const toCanvas = (view: View, px: number, py: number) => ({ x: (px - view.x) / view.zoom, y: (py - view.y) / view.zoom });

export const percentOf = (zoom: number) => Math.max(1, Math.round(zoom * 100));
export const percent = (zoom: number) => `${percentOf(zoom)} %`;

/** The view saved for a page this session (Claude keeps it in sessionStorage). */
export function savedView(key: string): View | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(`design-view/${key}`) ?? "null") as View | null;
    if (v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom >= MIN_ZOOM && v.zoom <= MAX_ZOOM) return v;
  } catch {
    /* no saved view */
  }
  return null;
}

export function saveView(key: string, v: View): void {
  try {
    sessionStorage.setItem(`design-view/${key}`, JSON.stringify(v));
  } catch {
    /* storage full or off */
  }
}
