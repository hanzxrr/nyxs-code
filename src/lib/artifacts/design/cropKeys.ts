// Cropping a picture from the keyboard: the arrows move the picture under the kept window and
// plus and minus zoom it, on the crop's insets [top, right, bottom, left] in the picture's pixels.

export type Inset = [number, number, number, number];

/** The picture is never cropped below this many pixels a side. */
const MIN_SIDE = 8;
export const CROP_ZOOM = 1.1;

/** Moves the picture by (dx, dy): the window it shows slides the other way, kept on the picture. */
export function moveCrop(inset: Inset, dx: number, dy: number): Inset {
  const [t, r, b, l] = inset;
  const sx = Math.max(-l, Math.min(r, -dx));
  const sy = Math.max(-t, Math.min(b, -dy));
  return [t + sy, r - sx, b - sy, l + sx];
}

/** Zooms the picture by `factor` around the window's middle: a bigger picture shows less of it. */
export function zoomCrop(inset: Inset, w: number, h: number, factor: number): Inset {
  const [t, r, b, l] = inset;
  const cw = w - l - r;
  const ch = h - t - b;
  const nw = Math.max(MIN_SIDE, Math.min(w, cw / factor));
  const nh = Math.max(MIN_SIDE, Math.min(h, ch / factor));
  const cx = l + cw / 2;
  const cy = t + ch / 2;
  const nl = Math.max(0, Math.min(w - nw, cx - nw / 2));
  const nt = Math.max(0, Math.min(h - nh, cy - nh / 2));
  return [nt, w - nw - nl, h - nh - nt, nl];
}

/** What a key does while cropping: a move, a zoom, done, cancel, or nothing of the crop's. */
export function cropKey(key: string, mods: { ctrl: boolean; alt: boolean; shift: boolean }): { move: [number, number] } | { zoom: number } | "done" | "cancel" | null {
  if (mods.ctrl && (key === "z" || key === "Z") && !mods.shift) return "cancel";
  if (mods.ctrl || mods.alt) return null;
  const step = mods.shift ? 10 : 1;
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (arrows[key]) return { move: arrows[key] };
  if (key === "+" || key === "=") return { zoom: CROP_ZOOM };
  if (key === "-" || key === "_") return { zoom: 1 / CROP_ZOOM };
  if (key === "Enter" || key === "Escape") return "done";
  return null;
}
