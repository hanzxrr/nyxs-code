// Layout guides of an artboard (columns, rows, a grid), as Claude's: their defaults and bands.

import type { Guide } from "./model";

/** The default columns of an artboard of width `w`, as Claude's: 12 on a wide one, 8 on a
 *  medium one, 4 on a narrow one (count / gutter / margin). */
export function defaultColumns(w: number): Guide {
  if (w >= 1024) return { kind: "columns", count: 12, gutter: 24, margin: 80, align: "stretch", color: "rgba(255,0,0,0.1)" };
  if (w >= 600) return { kind: "columns", count: 8, gutter: 16, margin: 32, align: "stretch", color: "rgba(255,0,0,0.1)" };
  return { kind: "columns", count: 4, gutter: 12, margin: 16, align: "stretch", color: "rgba(255,0,0,0.1)" };
}

export const defaultGuide = (kind: Guide["kind"], w: number): Guide =>
  kind === "columns" ? defaultColumns(w) : kind === "rows" ? { kind: "rows", count: "auto", size: 8, gutter: 8, align: "start", color: "rgba(255,0,0,0.1)" } : { kind: "grid", size: 8, color: "rgba(255,0,0,0.1)" };

/** The bands of a column or row guide along a length, in px. */
export function guideBands(g: Guide, length: number): { at: number; size: number }[] {
  const gutter = g.gutter ?? 0;
  const align = g.align ?? "stretch";
  if (align === "stretch") {
    const margin = g.margin ?? 0;
    const count = g.count === "auto" || !g.count ? 1 : g.count;
    const size = Math.max(0, (length - margin * 2 - gutter * (count - 1)) / count);
    return Array.from({ length: count }, (_, i) => ({ at: margin + i * (size + gutter), size }));
  }
  const size = g.size ?? 8;
  const count = g.count === "auto" || !g.count ? Math.max(1, Math.floor((length + gutter) / (size + gutter))) : g.count;
  const total = count * size + (count - 1) * gutter;
  const offset = g.offset ?? 0;
  const start = align === "start" ? offset : align === "end" ? length - total - offset : (length - total) / 2;
  return Array.from({ length: count }, (_, i) => ({ at: start + i * (size + gutter), size }));
}
