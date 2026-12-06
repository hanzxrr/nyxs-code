import type { CanvasItem } from "./model";

/** A rectangle's corner radius when none was ever changed: 8 px. */
export const RECT_RADIUS = 8;

const key = (artifactId: string) => `design-rect-radius/${artifactId}`;

/** The radius the next rectangle of this design gets: the last one set on a rectangle, kept
 *  per design in `design-rect-radius/<path>`. */
export function rectRadius(artifactId: string): number {
  try {
    const raw = localStorage.getItem(key(artifactId));
    const v = Number(raw);
    return raw !== null && Number.isFinite(v) && v >= 0 ? v : RECT_RADIUS;
  } catch {
    return RECT_RADIUS;
  }
}

/** Remembers a rectangle's radius when a change sets one; nothing is kept for the default. */
export function rememberRectRadius(artifactId: string, item: CanvasItem | undefined, patch: Partial<CanvasItem>) {
  if (item?.kind !== "shape" || item.shape !== "rect" || !("css" in patch)) return;
  const raw = (patch.css as Record<string, string> | undefined)?.["border-radius"];
  if (raw === undefined || !/^\d+(\.\d+)?px$/.test(raw)) return;
  const v = parseFloat(raw);
  try {
    if (v === RECT_RADIUS) localStorage.removeItem(key(artifactId));
    else localStorage.setItem(key(artifactId), String(v));
  } catch {
    // Storage off: the next rectangle keeps the default.
  }
}

/** A new rectangle's `css`: nothing for the default radius. */
export function rectCss(artifactId: string): Record<string, string> | undefined {
  const r = rectRadius(artifactId);
  return r === RECT_RADIUS ? undefined : { "border-radius": `${r}px` };
}
