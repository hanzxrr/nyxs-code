import { isObj, readObject, text, type Obj } from "./json";

export type ChartType = "line" | "bar" | "scatter";

export interface ChartPoint {
  x: number;
  y: number;
  label?: string;
}

export interface ChartSeries {
  name?: string;
  /** One per label; null where there is no data. Empty in a scatter chart. */
  values: (number | null)[];
  /** Scatter only. */
  points: ChartPoint[];
}

export interface ChartSpec {
  type: ChartType;
  title?: string;
  subtitle?: string;
  labels: string[];
  stacked: boolean;
  xTitle?: string;
  yTitle?: string;
  /** Written with every value: "%", "ms", "€", "$". */
  unit?: string;
  min?: number;
  max?: number;
  series: ChartSeries[];
}

/** Colours there are (`--chart-1`…); the series past them are drawn in grey. */
export const CHART_COLORS = 8;

const TYPES: Record<string, ChartType> = { line: "line", area: "line", bar: "bar", column: "bar", pie: "bar", scatter: "scatter", point: "scatter" };

const number = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

function point(v: unknown): ChartPoint | null {
  const [x, y] = Array.isArray(v) ? [number(v[0]), number(v[1])] : isObj(v) ? [number(v.x), number(v.y)] : [null, null];
  return x === null || y === null ? null : { x, y, label: isObj(v) ? text(v.label) : undefined };
}

/** A ```chart block (the shape is in the visuals prompt). Null when there is nothing to draw, and
 *  the block then shows as the code it is. */
export function parseChart(source: string): ChartSpec | null {
  const raw = readObject(source);
  const type = raw && TYPES[String(raw.type ?? "bar").toLowerCase()];
  if (!raw || !type || !Array.isArray(raw.series)) return null;
  const x: Obj = isObj(raw.x) ? raw.x : {};
  const y: Obj = isObj(raw.y) ? raw.y : {};
  const series = raw.series.flatMap((s): ChartSeries[] => {
    if (!isObj(s)) return [];
    const list = Array.isArray(s.values) ? s.values : Array.isArray(s.points) ? s.points : Array.isArray(s.data) ? s.data : [];
    const points = type === "scatter" ? list.flatMap((p) => point(p) ?? []) : [];
    const values = type === "scatter" ? [] : list.map(number);
    if (!points.length && !values.some((v) => v !== null)) return [];
    return [{ name: text(s.name), values, points }];
  });
  if (!series.length) return null;
  const given = Array.isArray(raw.labels) ? raw.labels : Array.isArray(x.labels) ? x.labels : [];
  const count = Math.max(0, ...series.map((s) => s.values.length));
  const min = number(y.min) ?? undefined;
  const max = number(y.max) ?? undefined;
  const sane = min === undefined || max === undefined || min < max;
  return {
    type,
    title: text(raw.title),
    subtitle: text(raw.subtitle),
    labels: Array.from({ length: count }, (_, i) => text(given[i]) ?? String(i + 1)),
    // Adding up means nothing with values on both sides of zero.
    stacked: type === "bar" && raw.stacked === true && series.length > 1 && series.every((s) => s.values.every((v) => (v ?? 0) >= 0)),
    xTitle: text(x.title),
    yTitle: text(y.title),
    unit: text(y.unit) ?? text(raw.unit),
    min: sane ? min : undefined,
    max: sane ? max : undefined,
    series,
  };
}

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Round ticks that cover `lo`–`hi`, about `count` of them. A limit the block gives is kept. */
export function niceScale(lo: number, hi: number, count: number, fixed: { min?: number; max?: number } = {}): Scale {
  let a = fixed.min ?? lo;
  let b = fixed.max ?? hi;
  if (!(b > a)) {
    const pad = Math.abs(a) || 1;
    if (fixed.max === undefined) b = a + pad;
    else a = b - pad;
  }
  const rough = (b - a) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999) ?? 10 * power;
  const min = fixed.min ?? Math.floor(a / step + 1e-9) * step;
  const max = fixed.max ?? Math.ceil(b / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-9; k++) ticks.push(Number((k * step).toPrecision(12)));
  return { min, max, ticks };
}

/** The span the values take: from zero in bars (their length is the value) and wherever zero is
 *  near; a line far from it is drawn close up, so its shape shows. */
export function valueRange(spec: ChartSpec): [number, number] {
  const all =
    spec.type === "scatter"
      ? spec.series.flatMap((s) => s.points.map((p) => p.y))
      : spec.stacked
        ? spec.labels.map((_, i) => spec.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0))
        : spec.series.flatMap((s) => s.values.filter((v) => v !== null));
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  if (spec.type === "bar" || (lo >= 0 && lo < hi * 0.6)) return [Math.min(0, lo), Math.max(0, hi)];
  return [lo, hi];
}

const PREFIXED = new Set(["$", "£", "¥", "US$"]);

/** How this chart writes a number: "1.840 ms", "39 %", "$12.5K" on the axis once it reaches tens
 *  of thousands. */
export function numberFormat(locale: string, unit: string | undefined, compact = false): (n: number) => string {
  const f = new Intl.NumberFormat(locale, compact ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
  if (!unit) return (n) => f.format(n);
  if (PREFIXED.has(unit)) return (n) => (n < 0 ? "-" : "") + unit + f.format(Math.abs(n));
  return (n) => `${f.format(n)} ${unit}`;
}
