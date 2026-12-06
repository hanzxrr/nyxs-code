import type { CSSProperties } from "react";
import type { MediaCrop } from "./model";

/** No crop: the whole picture, covering its box from its middle. */
export const NO_CROP: MediaCrop = { zoom: 1, x: 0.5, y: 0.5 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A crop kept in range (zoom 1..50 to 4 decimals, x and y 0..1 to 5); none when it's the whole. */
export function tidyCrop(c: MediaCrop): MediaCrop | undefined {
  const zoom = Math.round(clamp(c.zoom, 1, 50) * 1e4) / 1e4;
  const x = Math.round(clamp(c.x, 0, 1) * 1e5) / 1e5;
  const y = Math.round(clamp(c.y, 0, 1) * 1e5) / 1e5;
  return zoom === 1 && x === 0.5 && y === 0.5 ? undefined : { zoom, x, y };
}

/** How a cropped picture is drawn in its box (which clips it): covering it, from the crop's
 *  point, zoomed around that point. */
export function cropStyle(c: MediaCrop | undefined): CSSProperties {
  if (!c) return {};
  const at = `${c.x * 100}% ${c.y * 100}%`;
  return { objectPosition: at, ...(c.zoom !== 1 ? { transform: `scale(${c.zoom})`, transformOrigin: at } : {}) };
}

/** The crop moved by a drag of (dx, dy) canvas px over a box w×h: the picture follows the pointer. */
export function panCrop(c: MediaCrop, dx: number, dy: number, w: number, h: number): MediaCrop {
  return { ...c, x: clamp(c.x - dx / Math.max(1, w * c.zoom), 0, 1), y: clamp(c.y - dy / Math.max(1, h * c.zoom), 0, 1) };
}

/** The crop zoomed by a factor (in 1..50). */
export function zoomCrop(c: MediaCrop, factor: number): MediaCrop {
  return { ...c, zoom: clamp(c.zoom * factor, 1, 50) };
}
