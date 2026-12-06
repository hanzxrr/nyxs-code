// Layout guides of an artboard (columns, rows, a grid): their defaults, the values
// they take when one is missing, their limits and bands.

import type { DesignDoc, Guide } from "./model";

export const GUIDE_COLOR = "rgba(255, 0, 0, 0.1)";

/** The default columns of an artboard of width `w`: 12 on a wide one, 8 on a
 *  medium one, 4 on a narrow one (count / gutter / margin). */
export function defaultColumns(w: number): Guide {
  if (w >= 1024) return { kind: "columns", count: 12, gutter: 24, margin: 80 };
  if (w >= 600) return { kind: "columns", count: 8, gutter: 16, margin: 32 };
  return { kind: "columns", count: 4, gutter: 12, margin: 16 };
}

/** What the "+" adds. */
export const defaultGuide = (kind: Guide["kind"], w: number): Guide => (kind === "columns" ? defaultColumns(w) : kind === "rows" ? { kind: "rows", count: "auto", size: 8, gutter: 8 } : { kind: "grid", size: 8 });

/** A guide with every missing value filled as it is drawn. */
export function effectiveGuide(g: Guide): Required<Omit<Guide, "hidden">> & { hidden: boolean } {
  const rows = g.kind === "rows";
  return {
    kind: g.kind,
    color: g.color ?? GUIDE_COLOR,
    align: g.align ?? (rows ? "start" : "stretch"),
    size: g.size ?? (g.kind === "columns" ? 64 : 8),
    gutter: g.gutter ?? (rows ? 8 : 24),
    count: g.count ?? (rows ? "auto" : 12),
    margin: g.margin ?? 0,
    offset: g.offset ?? 0,
    hidden: !!g.hidden,
  };
}

/** How many bands an automatic count makes: 12 columns or 4 rows when they stretch, otherwise as
 *  many as fit (the offset taken off but for centered ones), 1 to 1000. */
export function guideCount(g: Guide, length: number): number {
  const e = effectiveGuide(g);
  if (e.count !== "auto") return e.count;
  if (e.align === "stretch") return g.kind === "rows" ? 4 : 12;
  const room = length - (e.align === "center" ? 0 : e.offset);
  return Math.max(1, Math.min(1000, Math.floor((room + e.gutter) / (e.size + e.gutter))));
}

/** The bands of a column or row guide along a length, in px. */
export function guideBands(g: Guide, length: number): { at: number; size: number }[] {
  const e = effectiveGuide(g);
  const count = guideCount(g, length);
  if (e.align === "stretch") {
    const size = Math.max(0, (length - e.margin * 2 - e.gutter * (count - 1)) / count);
    return Array.from({ length: count }, (_, i) => ({ at: e.margin + i * (size + e.gutter), size }));
  }
  const total = count * e.size + (count - 1) * e.gutter;
  const start = e.align === "start" ? e.offset : e.align === "end" ? length - total - e.offset : (length - total) / 2;
  return Array.from({ length: count }, (_, i) => ({ at: start + i * (e.size + e.gutter), size: e.size }));
}

const COLOR_RE = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgba?|hsla?)\([^)]*\))$/i;
const fit = (v: number | undefined, lo: number, hi: number) => (v === undefined || !Number.isFinite(v) ? undefined : Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100);

/** A guide as it is saved: two decimals, each value in its range, a valid color. */
export function cleanGuide(g: Guide): Guide {
  const out: Guide = { kind: g.kind };
  if (g.kind === "grid") {
    const size = fit(g.size, 1, 2000);
    if (size !== undefined) out.size = size;
  } else {
    if (g.count === "auto") out.count = "auto";
    else if (g.count !== undefined) out.count = Math.round(fit(g.count, 1, 64)!);
    if (g.align) out.align = g.align;
    for (const [k, hi] of [
      ["size", 4000],
      ["gutter", 4000],
      ["margin", 4000],
      ["offset", 8000],
    ] as const) {
      const v = fit(g[k], k === "size" ? 1 : 0, hi);
      if (v !== undefined) out[k] = v;
    }
  }
  if (g.color && g.color.length <= 40 && COLOR_RE.test(g.color.trim())) out.color = g.color.trim();
  if (g.hidden) out.hidden = true;
  return out;
}

/** Whether only artboards' guides differ between two versions of a design (an undo of a guide
 *  change, which the editor announces as such). */
export function onlyGuidesChanged(a: DesignDoc | null, b: DesignDoc | null): boolean {
  if (!a || !b) return false;
  const strip = (d: DesignDoc) => JSON.stringify(d.pages.map((p) => p.items.map((i) => (i.kind === "artboard" ? { ...i, guides: undefined } : i))));
  const guides = (d: DesignDoc) => JSON.stringify(d.pages.map((p) => p.items.map((i) => (i.kind === "artboard" ? (i.guides ?? []) : null))));
  return strip(a) === strip(b) && guides(a) !== guides(b);
}
