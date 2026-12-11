import { useEffect, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import type { UsageGroup, UsageSummary } from "@/lib/usageStats";
import { SegmentedControl } from "../settingsControls";
import { CountUp, ProviderLogo } from "./usageUi";
import { modelHue, providerHue, providerName, useGrown, useUsageFormat } from "./usageFormat";

type Metric = "tokens" | "cost";

const W = 900;
const H = 150;
const PAD_LEFT = 52;
const PAD_BOTTOM = 20;

/** Tokens (or cost) per day as a smooth area, drawn in from the left; hovering shows the day. */
function AreaChart({ days, metric }: { days: UsageSummary["days"]; metric: Metric }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const values = days.map((d) => (metric === "tokens" ? d.tokens : d.costUsd));
  const top = Math.max(...values, 0);
  // With nothing to draw, the scale still needs a size, but only the 0 line is labelled.
  const max = top * 1.08 || 1;
  const n = values.length;
  const x = (i: number) => PAD_LEFT + (n > 1 ? (i / (n - 1)) * (W - PAD_LEFT - 6) : (W - PAD_LEFT) / 2);
  const y = (v: number) => 8 + (1 - v / max) * (H - 8 - PAD_BOTTOM);
  const fmt = metric === "tokens" ? f.tokens : f.usd;

  let line = `M${x(0)},${y(values[0] ?? 0)}`;
  for (let i = 1; i < n; i++) {
    const cx = (x(i - 1) + x(i)) / 2;
    line += ` C${cx},${y(values[i - 1])} ${cx},${y(values[i])} ${x(i)},${y(values[i])}`;
  }
  const step = Math.max(1, Math.ceil(n / 6));
  const onMove = (e: React.MouseEvent) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || n === 0) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - PAD_LEFT) / (W - PAD_LEFT - 6)) * (n - 1)))));
  };

  return (
    <div className="relative">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H + 4}`} className="block w-full overflow-visible" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={metric === "tokens" ? t.tokensPerDay : t.costPerDay}>
        <defs>
          <linearGradient id="usage-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.4" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
          <clipPath id="usage-reveal">
            <rect x="0" y="0" height={H} width={W}>
              <animate attributeName="width" from="0" to={W} dur="0.9s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.2 0.8 0.2 1" />
            </rect>
          </clipPath>
        </defs>
        {(top > 0 ? [0, 0.5, 1] : [0]).map((k) => (
          <g key={k}>
            <line x1={PAD_LEFT} x2={W} y1={y((max / 1.08) * k)} y2={y((max / 1.08) * k)} stroke="var(--bg-200)" />
            <text x={PAD_LEFT - 8} y={y((max / 1.08) * k) + 4} textAnchor="end" className="fill-text-400 text-[11px]">{fmt((max / 1.08) * k)}</text>
          </g>
        ))}
        <g clipPath="url(#usage-reveal)" key={`${metric}-${n}`}>
          <path d={`${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)}Z`} fill="url(#usage-area)" />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} />
        </g>
        {days.map((d, i) => (i % step === 0 ? <text key={d.day} x={x(i)} y={H} textAnchor="middle" className="fill-text-400 text-[11px]">{f.day(d.day)}</text> : null))}
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={8} y2={H - PAD_BOTTOM} stroke="var(--text-400)" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(values[hover])} r={4} fill="var(--accent)" stroke="var(--bg-100)" strokeWidth={2} />
          </>
        )}
      </svg>
      {hover !== null && (
        <span
          className="app-tooltip pointer-events-none absolute z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap px-2.5 py-1.5 text-[12px] shadow-xl"
          style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(values[hover]) / (H + 4)) * 100}%`, marginTop: -10 }}
        >
          <span className="font-semibold">{metric === "tokens" ? t.dayTokens.replace("{tokens}", f.tokens(values[hover])) : f.usd(values[hover])}</span>
          <span className="app-tooltip-muted"> · {f.day(days[hover].day)}</span>
        </span>
      )}
    </div>
  );
}

type Slice = { id: string; provider: string; name: string; sub?: string; tokens: number; color: string };

const RING_N = 120;
const RING_C = 120; // centre of the ring in its 240 px box
const RING_IN = 84;
const RING_OUT = 110;

/** How far the tick under the pointer reaches out past the ring, in px. */
const TICK_REACH = 22;

const reducedMotion = () =>
  typeof document !== "undefined" &&
  (document.documentElement.dataset.reduceMotion === "on" ||
    (document.documentElement.dataset.reduceMotion !== "off" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));

/** How far each tick reaches out, 0…1: all the way for the tick under the pointer, a little for
 *  the one on each side of it, easing as the pointer moves and back to 0 when it leaves. */
function useTickGlow(count: number, pointer: number | null): number[] {
  const [glow, setGlow] = useState<number[]>(() => Array(count).fill(0));
  const current = useRef<number[]>(glow);
  const frame = useRef(0);
  useEffect(() => {
    const target = (i: number) => {
      if (pointer === null) return 0;
      const d = Math.min(Math.abs(i - pointer), count - Math.abs(i - pointer)); // around the ring
      return d === 0 ? 1 : d === 1 ? 0.3 : 0;
    };
    // With reduced motion the first frame jumps straight to the end.
    const instant = reducedMotion();
    // Time from the frames themselves: their clock may not be performance.now()'s.
    let last: number | null = null;
    const step = (now: number) => {
      const dt = last === null ? 16 : Math.min(100, Math.max(0, now - last));
      const k = instant ? 1 : 1 - Math.exp(-dt / 60);
      last = now;
      let moving = false;
      const next = Array.from({ length: count }, (_, i) => {
        const goal = target(i);
        const v = current.current[i] ?? 0;
        const n = v + (goal - v) * k;
        if (Math.abs(goal - n) > 0.004) {
          moving = true;
          return n;
        }
        return goal;
      });
      current.current = next;
      setGlow(next);
      if (moving) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [count, pointer]);
  return glow;
}

/** A ring of ticks, each slice's share in its colour. Pointing at the ring stretches out the tick
 *  under the pointer (its neighbours a little) and names that slice in the middle and below;
 *  pointing at a row of the legend dims the other slices. */
function Ring({ slices, total, hot, onHot }: { slices: Slice[]; total: number; hot: number | null; onHot: (i: number | null) => void }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const ticks: { a: number; color: string; slice: number }[] = [];
  let k = 0;
  slices.forEach((s, si) => {
    const count = Math.max(s.tokens > 0 ? 1 : 0, Math.round((s.tokens / (total || 1)) * RING_N));
    for (let j = 0; j < count && k < RING_N; j++, k++) ticks.push({ a: (k / RING_N) * Math.PI * 2 - Math.PI / 2, color: s.color, slice: si });
  });
  const [pointer, setPointer] = useState<number | null>(null);
  const glow = useTickGlow(RING_N, pointer);
  const focus = hot !== null ? slices[hot] : slices[0];
  const pct = focus && total ? Math.round((focus.tokens / total) * 100) : 0;

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + RING_C);
    const dy = e.clientY - (r.top + RING_C);
    const dist = Math.hypot(dx, dy);
    if (dist < RING_IN - 14 || dist > RING_OUT + 30) return leave();
    const turn = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    const at = Math.floor((turn / (Math.PI * 2)) * RING_N) % RING_N;
    setPointer(at);
    onHot(ticks[at] ? ticks[at].slice : null);
  };
  const leave = () => {
    setPointer(null);
    onHot(null);
  };

  return (
    <div className="relative h-60 w-60 shrink-0" onPointerMove={onMove} onPointerLeave={leave}>
      <svg width={240} height={240} aria-hidden overflow="visible" key={slices.map((s) => s.id).join("|")}>
        {ticks.map((tk, i) => {
          const g = glow[i] ?? 0;
          const inner = RING_IN;
          const outer = RING_OUT + TICK_REACH * g;
          return (
            <line
              key={i}
              x1={RING_C + Math.cos(tk.a) * inner}
              y1={RING_C + Math.sin(tk.a) * inner}
              x2={RING_C + Math.cos(tk.a) * outer}
              y2={RING_C + Math.sin(tk.a) * outer}
              stroke={tk.color}
              strokeWidth={2.6}
              strokeLinecap="round"
              className="usage-tick transition-opacity duration-200"
              style={{ animationDelay: `${i * 5}ms`, opacity: hot === null || hot === tk.slice ? 1 : 0.18 }}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[28px] font-semibold text-text-100 tabular-nums">{pct}%</span>
        <span className="mt-0.5 max-w-[120px] truncate text-center text-[12px] text-text-400">{hot !== null && focus ? focus.name : t.metricTokens}</span>
      </div>
      {hot !== null && focus && (
        <span
          className="app-tooltip pointer-events-none absolute left-1/2 top-[188px] z-10 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-[12px] shadow-xl"
          role="status"
        >
          <ProviderLogo provider={focus.provider} className="w-3.5 h-3.5" />
          <span>{focus.name}</span>
          <span className="font-semibold tabular-nums">{f.tokens(focus.tokens)}</span>
        </span>
      )}
    </div>
  );
}

export function UsageAnalytics({ summary, rangeControl }: { summary: UsageSummary; rangeControl: React.ReactNode }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const grown = useGrown();
  const [metric, setMetric] = useState<Metric>("tokens");
  const [dist, setDist] = useState<"provider" | "model">("provider");
  const [hot, setHot] = useState<number | null>(null);
  const average = summary.days.length ? summary.tokens / summary.days.length : 0;

  const slices: Slice[] = useMemo(() => {
    if (dist === "provider") {
      return summary.byProvider.map((g, i) => ({ id: g.id, provider: g.provider, name: providerName(g.provider, t.earlierSessions), tokens: g.tokens, color: providerHue(g.provider, i) }));
    }
    const seen = new Map<string, number>();
    return summary.byModel.map((g: UsageGroup, i) => {
      const nth = seen.get(g.provider) ?? 0;
      seen.set(g.provider, nth + 1);
      return { id: g.id, provider: g.provider, name: g.label ?? (g.model || t.earlierSessions), sub: g.provider ? providerName(g.provider, "") : undefined, tokens: g.tokens, color: modelHue(g.provider, nth, i) };
    });
  }, [dist, summary, t.earlierSessions]);

  const split = [
    { key: "input", label: t.input, value: summary.split.input, color: "#4a8fe4" },
    { key: "cacheRead", label: t.cacheRead, value: summary.split.cacheRead, color: "var(--text-400)" },
    { key: "cacheWrite", label: t.cacheWrite, value: summary.split.cacheWrite, color: "#a78bfa" },
    { key: "output", label: t.output, value: summary.split.output, color: "#34d399" },
  ];
  const pctOf = (v: number) => (summary.tokens ? (v / summary.tokens) * 100 : 0);
  const pctText = (v: number) => `${pctOf(v).toLocaleString(f.locale, { maximumFractionDigits: 1 })}%`;

  return (
    <div className="usage-pane">
      <div className="relative mt-6 text-center">
        <p className="text-[14px] text-text-300">{metric === "tokens" ? t.tokensProcessed : t.apiCost}</p>
        <p className="mt-1 text-[52px] font-semibold leading-[1.1] tracking-[-0.03em] text-text-100 tabular-nums">
          <CountUp value={metric === "tokens" ? summary.tokens : summary.costUsd} format={metric === "tokens" ? f.tokens : f.usd} />
        </p>
        <p className="mt-1 text-[12px] text-text-400">{metric === "tokens" ? t.tokensProcessedNote : t.apiCostNote}</p>
        <div className="absolute right-0 top-0 flex flex-col items-end gap-1.5">
          <SegmentedControl<Metric> value={metric} options={[{ id: "cost", label: t.metricCost }, { id: "tokens", label: t.metricTokens }]} onChange={setMetric} />
          {rangeControl}
        </div>
      </div>

      <section className="mt-8">
        <h4 className="mb-2 text-[13px] font-medium text-text-100">{metric === "tokens" ? t.tokensPerDay : t.costPerDay}</h4>
        <AreaChart days={summary.days} metric={metric} />
      </section>

      <div className="mt-6 grid grid-cols-5">
        <Kpi value={<CountUp value={summary.costUsd} format={f.usd} />} label={t.apiCost} />
        <Kpi value={<CountUp value={summary.turns} format={f.count} />} label={t.turns} />
        <Kpi value={<>{summary.activeDays} <small className="text-[12px] font-normal text-text-400">/ {summary.days.length}</small></>} label={t.activeDays} />
        <Kpi value={<CountUp value={average} format={f.tokens} />} label={t.dailyAverage} />
        <Kpi
          value={summary.peak ? <>{f.day(summary.peak.day)} <small className="text-[12px] font-normal text-text-400">·</small> <CountUp value={summary.peak.tokens} format={f.tokens} /></> : "—"}
          label={t.busiestDay}
        />
      </div>

      <div className="mt-5 flex h-1.5 gap-0.5 overflow-hidden rounded-[3px] bg-bg-200">
        {split.map((s) => (
          <span
            key={s.key}
            className="block h-full transition-[width] duration-1000 ease-out"
            style={{ width: grown ? `${s.value ? Math.max(pctOf(s.value), 0.6) : 0}%` : 0, background: s.color }}
            data-tooltip={s.label}
          />
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-4">
        {split.map((s) => (
          <div key={s.key} className="text-[12px] text-text-300">
            <span className="mr-1.5 inline-block h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
            {s.label}
            <p className="mt-0.5 font-medium text-text-100 tabular-nums">
              {f.tokens(s.value)} <span className="font-normal text-text-400">· {pctText(s.value)}</span>
            </p>
          </div>
        ))}
      </div>

      <section className="mt-11">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div />
          <h3 className="text-[18px] font-medium text-text-100">{t.distribution}</h3>
          <div className="flex justify-end">
            <SegmentedControl<"provider" | "model">
              value={dist}
              options={[{ id: "provider", label: t.distProvider }, { id: "model", label: t.distModel }]}
              onChange={(v) => {
                setDist(v);
                setHot(null);
              }}
            />
          </div>
        </div>
        {slices.length ? (
          <div className="mt-5 grid grid-cols-[260px_minmax(0,1fr)] items-center gap-10">
            <Ring slices={slices} total={summary.tokens} hot={hot} onHot={setHot} />
            <div>
              {slices.map((s, i) => (
                <div
                  key={s.id}
                  onMouseEnter={() => setHot(i)}
                  onMouseLeave={() => setHot(null)}
                  className="grid grid-cols-[minmax(0,1fr)_90px_56px] items-center rounded-[6px] px-2 py-[7px] text-[13px] transition-[background-color,opacity] duration-150 hover:bg-bg-200"
                  style={{ opacity: hot === null || hot === i ? 1 : 0.4 }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: s.color }} />
                    <ProviderLogo provider={s.provider} className="w-3.5 h-3.5" />
                    <span className="truncate text-text-100">{s.name}</span>
                    {s.sub && <span className="shrink-0 text-[12px] text-text-400">· {s.sub}</span>}
                  </span>
                  <span className="text-right text-text-100 tabular-nums">{f.tokens(s.tokens)}</span>
                  <span className="text-right text-text-400 tabular-nums">{pctText(s.tokens)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-6 text-center text-[13px] text-text-400">{t.empty}</p>
        )}
      </section>

      {summary.byModel.length > 0 && (
        <section className="mt-10">
          <h4 className="text-[13px] font-medium text-text-100">
            {t.byModel} <span className="ml-1.5 text-[12px] font-normal text-text-400">{t.modelsCount.replace("{n}", String(summary.byModel.length))}</span>
          </h4>
          <table className="mt-2.5 w-full border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-bg-300 text-[12px] text-text-300">
                <th className="pb-2 text-left font-medium">{t.colModel}</th>
                <th className="pb-2 pl-4 text-right font-medium">{t.turns}</th>
                <th className="pb-2 pl-4 text-right font-medium">{t.metricTokens}</th>
                <th className="pb-2 pl-4 text-right font-medium">{t.colApiCost}</th>
              </tr>
            </thead>
            <tbody>
              {summary.byModel.map((g) => (
                <tr key={g.id} className="border-b border-bg-200 last:border-0">
                  <td className="py-2.5">
                    <span className="flex items-center gap-2">
                      <ProviderLogo provider={g.provider} className="w-3.5 h-3.5" />
                      <span className="text-text-100">{g.label ?? (g.model || t.earlierSessions)}</span>
                      {g.provider ? <span className="text-[12px] text-text-400">{providerName(g.provider, "")}</span> : <span className="text-text-400" data-tooltip={t.earlierNote} aria-label={t.earlierNote}><Info className="h-3.5 w-3.5" strokeWidth={1.75} /></span>}
                    </span>
                  </td>
                  <td className="py-2.5 pl-4 text-right text-text-200">{g.turns ? f.count(g.turns) : "—"}</td>
                  <td className="py-2.5 pl-4 text-right text-text-200">{f.tokens(g.tokens)}</td>
                  <td className="py-2.5 pl-4 text-right text-text-200">{g.costUsd ? f.usd(g.costUsd) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Kpi({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div>
      <p className="text-[17px] font-semibold text-text-100 tabular-nums">{value}</p>
      <p className="mt-0.5 text-[12px] text-text-400">{label}</p>
    </div>
  );
}
