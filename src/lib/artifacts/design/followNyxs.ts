import type { View } from "./viewport";

type Box = { x: number; y: number; w: number; h: number };
export type Heading = "n" | "e" | "s" | "w";

/** The part of the canvas on screen, in canvas units. */
export function visibleRect(view: View, size: { w: number; h: number }): Box {
  return { x: -view.x / view.zoom, y: -view.y / view.zoom, w: size.w / view.zoom, h: size.h / view.zoom };
}

/** Some of `box` is on screen. */
export function onScreen(box: Box, view: View, size: { w: number; h: number }): boolean {
  const r = visibleRect(view, size);
  return box.x < r.x + r.w && box.x + box.w > r.x && box.y < r.y + r.h && box.y + box.h > r.y;
}

/** Where the boxes are from the middle of the screen, along the axis they're furthest on (where
 *  the "New while Nyxs works" chip points). */
export function headingTo(boxes: Box[], view: View, size: { w: number; h: number }): Heading {
  const r = visibleRect(view, size);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  // In screens: how far the group is past each edge, so a wide screen doesn't favour up and down.
  const dx = ((x0 + x1) / 2 - (r.x + r.w / 2)) / r.w;
  const dy = ((y0 + y1) / 2 - (r.y + r.h / 2)) / r.h;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "e" : "w";
  return dy >= 0 ? "s" : "n";
}

/** The box around them all, to frame them. */
export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The tip shown on the creation card `ms` after Nyxs started: none for 3 s, then the next every
 *  5 s (-1 = "Nyxs is working…"). */
export function tipAt(ms: number, count: number): number {
  return ms < 3000 ? -1 : Math.floor((ms - 3000) / 5000) % count;
}
