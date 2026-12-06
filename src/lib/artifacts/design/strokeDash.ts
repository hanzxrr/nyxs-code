import type { StrokeStyle } from "./model";

/** A line style's dash pattern for a stroke `width` px wide: dashes as long as three widths,
 *  dots one unit long with gaps of two widths and one; none for a solid line. */
export function dashFor(width: number, style: StrokeStyle): string | null {
  const w = Math.min(300, Math.max(1, Math.round(width)));
  return style === "solid" ? null : style === "dashed" ? `${3 * w} ${3 * w}` : `1 ${2 * w + 1}`;
}

/** An SVG element's stroke pattern for a line style (an artboard's drawing, not a canvas stroke):
 *  dashes of 6 with gaps of 4, dots of 1 with gaps of 3, none for solid. */
export function svgDash(style: StrokeStyle): string | null {
  return style === "solid" ? null : style === "dashed" ? "6 4" : "1 3";
}

/** The line style a dash pattern draws: solid when there is none, dotted with short dashes,
 *  dashed with longer ones; null for any other pattern. */
export function dashStyle(dash: string | undefined | null): StrokeStyle | null {
  const v = dash?.trim() ?? "";
  if (v === "" || v === "none") return "solid";
  const n = v.split(/[\s,]+/).map((x) => (/^\d+(\.\d+)?(px)?$/.test(x) ? parseFloat(x) : Number.NaN));
  if (n.some(Number.isNaN)) return null;
  if (n.every((x) => x === 0)) return "solid";
  if (n.length !== 2) return null;
  return n[0] <= 2 ? "dotted" : "dashed";
}
