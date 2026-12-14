import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { CHART_COLORS, niceScale, numberFormat, parseChart, valueRange, type ChartSpec } from "@/lib/rich/chart";
import { cn } from "@/lib/utils";
import { copyVisualImage } from "@/lib/visualActions";
import { CodeBlock } from "../markdown";
import { MarkdownTable } from "../MarkdownTable";
import { CardAction, CopyAction } from "./CardAction";
import { CardSkeleton } from "./CardSkeleton";

const HEIGHT = 240;
/** About how wide a character of the 12 px labels is, where there is no canvas to measure with. */
const CHAR = 6.6;
const ROW = 30;
const BAR = 24;

const colorOf = (k: number) => (k < CHART_COLORS ? `var(--chart-${k + 1})` : "var(--text-500)");

let ruler: CanvasRenderingContext2D | null | undefined;

/** How wide a 12 px label comes out in the app's font. */
function textWidth(s: string): number {
  ruler ??= typeof CanvasRenderingContext2D === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!ruler) return s.length * CHAR;
  ruler.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(ruler.measureText(s).width);
}

/** `s` cut to fit in `room` pixels. */
function shorten(s: string, room: number): string {
  if (textWidth(s) <= room) return s;
  let n = s.length - 1;
  while (n > 1 && textWidth(`${s.slice(0, n)}…`) > room) n--;
  return `${s.slice(0, n)}…`;
}

/** What the pointer (or the keyboard) is on: a label's place, or a point of a scatter chart. */
interface Mark {
  /** Where its tooltip goes. */
  x: number;
  y: number;
  heading?: string;
  rows: { color: string; name?: string; value: string }[];
}

interface Plot {
  height: number;
  marks: Mark[];
  /** The mark nearest a place of the drawing, or -1. */
  nearest: (x: number, y: number) => number;
  draw: (active: number) => ReactNode;
  /** The series are named at the end of their lines: no legend. */
  named: boolean;
}

/** A bar from `a` to `b` along its length, round only at the end that isn't on the baseline. */
function barPath(a: number, b: number, at: number, thick: number, across: boolean): string {
  const r = Math.min(3, Math.abs(b - a), thick / 2);
  const s = Math.sign(b - a) || 1;
  return across
    ? `M${a},${at}H${b - s * r}Q${b},${at} ${b},${at + r}V${at + thick - r}Q${b},${at + thick} ${b - s * r},${at + thick}H${a}Z`
    : `M${at},${a}V${b - s * r}Q${at},${b} ${at + r},${b}H${at + thick - r}Q${at + thick},${b} ${at + thick},${b - s * r}V${a}Z`;
}

interface PointLabel {
  x: number;
  y: number;
  anchor: "start" | "end";
  text: string;
}

/** The names beside the points of a scatter chart: to the right of each, or to its left near the
 *  edge. One that would run into a point or another name is left for the tooltip. */
function placePointLabels(names: (string | undefined)[], marks: Mark[], width: number): PointLabel[] {
  const taken: { l: number; r: number; t: number; b: number }[] = marks.map((m) => ({ l: m.x - 6, r: m.x + 6, t: m.y - 6, b: m.y + 6 }));
  const free = (box: (typeof taken)[number], own: number) => !taken.some((o, i) => i !== own && box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
  return names.flatMap((text, i): PointLabel[] => {
    if (!text) return [];
    const { x, y } = marks[i];
    const w = textWidth(text);
    for (const anchor of ["start", "end"] as const) {
      const l = anchor === "start" ? x + 9 : x - 9 - w;
      const box = { l, r: l + w, t: y - 8, b: y + 8 };
      if (box.l < 0 || box.r > width || !free(box, i)) continue;
      taken.push(box);
      return [{ x: anchor === "start" ? x + 9 : x - 9, y: y + 4, anchor, text }];
    }
    return [];
  });
}

function layout(spec: ChartSpec, width: number, locale: string, nameOf: (k: number) => string): Plot {
  const { series, labels } = spec;
  const full = numberFormat(locale, spec.unit);
  const [lo, hi] = valueRange(spec);
  const bars = spec.type === "bar";
  const longest = Math.max(0, ...labels.map(textWidth));
  // Names that don't fit under their columns read better as rows, when there is one value each.
  const across = bars && labels.length > 1 && longest > (width - 60) / labels.length - 8 && (series.length === 1 || spec.stacked);
  const axis = numberFormat(locale, spec.unit, Math.max(Math.abs(lo), Math.abs(hi)) >= 10_000);

  if (across) {
    const left = Math.min(longest + 10, width * 0.4);
    const right = textWidth(full(hi)) + 10;
    const { min, max } = niceScale(lo, hi, 4, spec);
    const px = (v: number) => left + ((v - min) / (max - min)) * (width - left - right);
    const zero = px(Math.max(min, Math.min(0, max)));
    const height = labels.length * ROW;
    const ends = labels.map((_, i) => {
      let at = 0;
      return series.map((s) => {
        const v = s.values[i];
        const from = spec.stacked ? at : 0;
        if (v !== null && v !== undefined) at = from + v;
        return { from, to: v ?? null };
      });
    });
    return {
      height,
      named: false,
      marks: labels.map((heading, i) => ({
        x: Math.min(width - 40, px(ends[i].reduce((sum, e) => (spec.stacked ? sum + (e.to ?? 0) : (e.to ?? 0)), 0))),
        y: i * ROW,
        heading,
        rows: series.flatMap((s, k) => (s.values[i] === null || s.values[i] === undefined ? [] : [{ color: colorOf(k), name: series.length > 1 ? nameOf(k) : undefined, value: full(s.values[i]!) }])),
      })),
      nearest: (_, y) => Math.max(0, Math.min(labels.length - 1, Math.floor(y / ROW))),
      draw: (active) => (
        <>
          <line x1={zero} x2={zero} y1={0} y2={height} className="stroke-bg-300" />
          {labels.map((label, i) => {
            const total = ends[i].reduce((sum, e) => sum + (e.to ?? 0), 0);
            return (
              <g key={i} opacity={active >= 0 && active !== i ? 0.45 : 1}>
                <text x={left - 10} y={i * ROW + ROW / 2 + 4} textAnchor="end">
                  {shorten(label, left - 10)}
                </text>
                {ends[i].map((e, k) =>
                  e.to === null ? null : (
                    <path key={k} d={barPath(px(e.from) + (e.from ? 2 : 0), px(spec.stacked ? e.from + e.to : e.to), i * ROW + 7, ROW - 14, true)} fill={colorOf(k)} />
                  ),
                )}
                <text x={Math.max(px(total), zero) + 8} y={i * ROW + ROW / 2 + 4} className="!fill-text-200">
                  {full(total)}
                </text>
              </g>
            );
          })}
        </>
      ),
    };
  }

  const scatter = spec.type === "scatter";
  // A wide chat gets a taller chart, so its lines aren't flattened.
  const tall = Math.max(HEIGHT, Math.min(340, Math.round(width * 0.3)));
  const { min, max, ticks } = niceScale(lo, hi, 5, spec);
  const left = Math.max(...ticks.map((v) => textWidth(axis(v)))) + 10;
  // Two measures need their names on their axes; one is already in the title or the subtitle.
  const top = scatter && spec.yTitle ? 30 : 14;
  const bottom = scatter && spec.xTitle ? 44 : 24;
  const plotH = tall - top - bottom;
  const y = (v: number) => top + plotH - ((v - min) / (max - min)) * plotH;

  // Lines are named where they end when the ends leave room for it.
  const ends = series.map((s) => s.values.at(-1) ?? null);
  const sorted = ends.filter((v) => v !== null).map(y).sort((a, b) => a - b);
  const nameRoom = Math.max(...series.map((_, k) => textWidth(nameOf(k)))) + 12;
  const named =
    spec.type === "line" &&
    series.length > 1 &&
    nameRoom < width * 0.3 &&
    sorted.length === series.length &&
    sorted.every((v, i) => !i || v - sorted[i - 1] >= 15);
  const right = named ? nameRoom : 10;
  const plotW = Math.max(40, width - left - right);

  const xs = scatter ? series.flatMap((s) => s.points.map((p) => p.x)) : [];
  const xScale = scatter ? niceScale(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(plotW / 90))) : null;
  const band = plotW / Math.max(1, labels.length);
  const x = (v: number) =>
    xScale ? left + ((v - xScale.min) / (xScale.max - xScale.min)) * plotW : bars ? left + (v + 0.5) * band : left + (labels.length > 1 ? (v / (labels.length - 1)) * plotW : plotW / 2);

  // As many names as fit, evenly apart.
  const apart = bars ? band : plotW / Math.max(1, labels.length - 1);
  const every = Math.max(1, Math.ceil((longest + 12) / apart));
  const place = (text: string, at: number) => {
    const half = textWidth(text) / 2;
    return Math.max(half, Math.min(width - half, at));
  };
  const plain = numberFormat(locale, undefined);
  const xAxis = numberFormat(locale, undefined, xs.some((v) => Math.abs(v) >= 10_000));

  const marks: Mark[] = scatter
    ? series.flatMap((s, k) =>
        s.points.map((p) => ({
          x: x(p.x),
          y: y(p.y),
          heading: p.label ?? (series.length > 1 ? nameOf(k) : undefined),
          rows: [
            { color: colorOf(k), name: spec.yTitle, value: full(p.y) },
            { color: "transparent", name: spec.xTitle ?? "x", value: plain(p.x) },
          ],
        })),
      )
    : labels.map((heading, i) => ({
        x: x(i),
        y: top,
        heading,
        rows: series.flatMap((s, k) => {
          const v = s.values[i];
          return v === null || v === undefined ? [] : [{ color: colorOf(k), name: series.length > 1 ? nameOf(k) : undefined, value: full(v) }];
        }),
      }));

  const pointLabels = scatter ? placePointLabels(series.flatMap((s) => s.points.map((p) => p.label)), marks, width) : [];

  const each = spec.stacked ? 1 : series.length;
  const thick = Math.max(2, Math.min(BAR, (band * 0.7 - 2 * (each - 1)) / each));
  const group = each * thick + (each - 1) * 2;
  // One bar per name carries its number, when all of them fit.
  const valued = bars && series.length === 1 && series[0].values.every((v) => v === null || textWidth(full(v)) + 8 < band);
  const base = y(Math.max(min, Math.min(0, max)));

  return {
    height: tall,
    named,
    marks,
    nearest: (mx, my) => {
      if (!scatter) return Math.max(0, Math.min(labels.length - 1, bars ? Math.floor((mx - left) / band) : Math.round((mx - left) / (apart || 1))));
      let best = -1;
      let distance = 24;
      marks.forEach((m, i) => {
        const d = Math.hypot(m.x - mx, m.y - my);
        if (d < distance) [best, distance] = [i, d];
      });
      return best;
    },
    draw: (active) => (
      <>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={left} x2={left + plotW} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-bg-300" : "stroke-bg-200"} />
            <text x={left - 8} y={y(v) + 4} textAnchor="end">
              {axis(v)}
            </text>
          </g>
        ))}
        {xScale
          ? xScale.ticks.map((v) => (
              <text key={v} x={place(xAxis(v), x(v))} y={tall - bottom + 19} textAnchor="middle">
                {xAxis(v)}
              </text>
            ))
          : labels.map((label, i) =>
              i % every ? null : (
                <text key={i} x={place(label, x(i))} y={tall - 5} textAnchor="middle">
                  {label}
                </text>
              ),
            )}
        {scatter && spec.yTitle && (
          <text x={0} y={11}>
            {spec.yTitle}
          </text>
        )}
        {scatter && spec.xTitle && (
          <text x={left + plotW} y={tall - 5} textAnchor="end">
            {spec.xTitle}
          </text>
        )}
        {pointLabels.map((l, i) => (
          <text key={`l${i}`} x={l.x} y={l.y} textAnchor={l.anchor} className="!fill-text-200">
            {l.text}
          </text>
        ))}
        {scatter &&
          marks.map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r={i === active ? 6 : 4} fill={m.rows[0].color} className="stroke-bg-100" strokeWidth={2} paintOrder="stroke" />
          ))}
        {bars &&
          labels.map((_, i) => {
            let at = 0;
            return (
              <g key={i} opacity={active >= 0 && active !== i ? 0.45 : 1}>
                {series.map((s, k) => {
                  const v = s.values[i];
                  if (v === null || v === undefined) return null;
                  if (spec.stacked) {
                    const from = at;
                    at += v;
                    return v > 0 && <path key={k} d={barPath(y(from) - (from ? 2 : 0), y(at), x(i) - thick / 2, thick, false)} fill={colorOf(k)} />;
                  }
                  return (
                    <Fragment key={k}>
                      <path d={barPath(base, y(v), x(i) - group / 2 + k * (thick + 2), thick, false)} fill={colorOf(k)} />
                      {valued && (
                        <text x={x(i)} y={v < 0 ? y(v) + 14 : y(v) - 6} textAnchor="middle" className="!fill-text-200">
                          {full(v)}
                        </text>
                      )}
                    </Fragment>
                  );
                })}
              </g>
            );
          })}
        {spec.type === "line" && (
          <>
            {active >= 0 && <line x1={x(active)} x2={x(active)} y1={top} y2={top + plotH} className="stroke-text-500" />}
            {series.map((s, k) => {
              // A gap in the data is a gap in the line.
              const d = s.values.map((v, i) => (v === null ? "" : `${i && s.values[i - 1] !== null ? "L" : "M"}${x(i)},${y(v)}`)).join("");
              const lone = s.values.map((v, i) => v !== null && (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null);
              const at = s.values[active] ?? null;
              return (
                <g key={k}>
                  <path d={d} fill="none" stroke={colorOf(k)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {s.values.map((v, i) => (v !== null && lone[i] ? <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={colorOf(k)} /> : null))}
                  {at !== null && <circle cx={x(active)} cy={y(at)} r={4} fill={colorOf(k)} className="stroke-bg-100" strokeWidth={2} />}
                  {named && (
                    <text x={left + plotW + 8} y={y(ends[k]!) + 4} className="!fill-text-200">
                      {nameOf(k)}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}
      </>
    ),
  };
}

/** The chart's numbers as a table's text cells. */
function tableOf(spec: ChartSpec, locale: string, nameOf: (k: number) => string): { header: string[]; rows: string[][] } {
  const f = numberFormat(locale, spec.unit);
  if (spec.type === "scatter") {
    const plain = numberFormat(locale, undefined);
    const tagged = spec.series.length > 1 || spec.series.some((s) => s.points.some((p) => p.label));
    return {
      header: [...(tagged ? [""] : []), spec.xTitle ?? "x", spec.yTitle ?? "y"],
      rows: spec.series.flatMap((s, k) => s.points.map((p) => [...(tagged ? [p.label ?? nameOf(k)] : []), plain(p.x), f(p.y)])),
    };
  }
  return {
    header: [spec.xTitle ?? "", ...spec.series.map((_, k) => nameOf(k))],
    rows: spec.labels.map((label, i) => [label, ...spec.series.map((s) => (s.values[i] === null || s.values[i] === undefined ? "–" : f(s.values[i]!)))]),
  };
}

const asIs = (text: string) => [text];

/** A ```chart block: the numbers the agent gives, drawn by the app, with the value under the
 *  pointer and the same numbers as a table. */
export const ChartCard = memo(function ChartCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const locale = getLanguage();
  const spec = useMemo(() => (closed ? parseChart(source) : null), [source, closed]);
  const boxRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(-1);
  const [asTable, setAsTable] = useState(false);
  const [capturing, setCapturing] = useState(false);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [spec]);

  const nameOf = (k: number) => spec?.series[k].name ?? t.series.replace("{n}", String(k + 1));
  const plot = spec && width > 0 ? layout(spec, width, locale, nameOf) : null;

  if (!closed) return <CardSkeleton kind="chart" label={t.drawing} />;
  if (!spec) return <CodeBlock lang="json" content={source} />;

  const label = spec.title ?? t.chart;
  const axes = spec.subtitle ?? (spec.type === "scatter" ? undefined : spec.yTitle);
  const mark = plot?.marks[active];
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setActive(plot!.nearest(e.clientX - r.left, e.clientY - r.top));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const n = plot!.marks.length;
    setActive((a) => (a < 0 ? (step > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, a + step))));
  };
  const copyImage = async () => {
    setCapturing(true);
    const done = !!boxRef.current && (await copyVisualImage(boxRef.current));
    setCapturing(false);
    return done;
  };
  const table = asTable ? tableOf(spec, locale, nameOf) : null;

  return (
    <div ref={boxRef} className="relative my-3 w-full rounded-[8px] border border-bg-300 bg-bg-100 px-4 pb-3 pt-3.5">
      <div className="mb-3 flex min-h-6 items-start gap-3">
        <div className="min-w-0 flex-1">
          {spec.title && <p className="text-[15px] font-medium leading-6 text-text-100">{spec.title}</p>}
          {axes && <p className="text-[12px] leading-5 text-text-400">{axes}</p>}
        </div>
        <div className={cn("-mr-1.5 flex shrink-0 gap-0.5", capturing && "invisible")}>
          <CopyAction label={t.copyImage} copy={copyImage} />
          <CardAction icon={asTable ? "Chart" : "Table"} label={asTable ? t.showChart : t.showTable} onClick={() => setAsTable((v) => !v)} />
        </div>
      </div>
      <div ref={areaRef} className="relative">
        {table ? (
          <MarkdownTable header={table.header} rows={table.rows} align={[]} id={0} inline={asIs} />
        ) : (
          <>
            {plot && (
              <svg
                width={width}
                height={plot.height}
                role="group"
                tabIndex={0}
                aria-label={label}
                onPointerMove={move}
                onPointerLeave={() => setActive(-1)}
                onKeyDown={key}
                onBlur={() => setActive(-1)}
                className="block overflow-visible rounded-[4px] outline-none focus-visible:ring-1 focus-visible:ring-accent [&_text]:fill-text-400 [&_text]:text-[12px] [&_text]:tabular-nums"
              >
                {plot.draw(active)}
              </svg>
            )}
            {mark && mark.rows.length > 0 && (
              <div
                role="status"
                style={mark.x > width / 2 ? { right: width - mark.x + 12, top: mark.y } : { left: mark.x + 12, top: mark.y }}
                className="pointer-events-none absolute z-10 rounded-[6px] border border-bg-300 bg-bg-0 px-2.5 py-1.5 text-[12px] leading-5 shadow-md"
              >
                {mark.heading && <div className="text-text-400">{mark.heading}</div>}
                {mark.rows.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden className="h-0.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                    <span className="font-medium tabular-nums text-text-100">{r.value}</span>
                    {r.name && <span className="text-text-400">{r.name}</span>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {!table && plot && !plot.named && spec.series.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text-300">
          {spec.series.map((_, k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("shrink-0", spec.type === "line" ? "h-0.5 w-3 rounded-full" : "h-2.5 w-2.5 rounded-[2px]")} style={{ background: colorOf(k) }} />
              {nameOf(k)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
