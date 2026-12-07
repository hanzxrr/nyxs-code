import { useLayoutEffect, useRef, useState } from "react";
import type { Translations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { normalizeCurve, presetCurve, SPEED_MAX, SPEED_MIN, type SpeedCurve, type SpeedPreset } from "@/lib/video/speedCurve";

/** The width it starts at; it then takes its column's whole width. */
const W = 296;
const H = 96;
const PAD = 10;
const LOG_MIN = Math.log2(SPEED_MIN);
const LOG_MAX = Math.log2(SPEED_MAX);

type T = Translations["videoPanel"];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const xOf = (frame: number, frames: number, w: number) => PAD + (frame / Math.max(1, frames - 1)) * (w - PAD * 2);
const yOf = (speed: number) => PAD + ((LOG_MAX - Math.log2(speed)) / (LOG_MAX - LOG_MIN)) * (H - PAD * 2);
const speedOfY = (y: number) => 2 ** (LOG_MAX - ((clamp(y, PAD, H - PAD) - PAD) / (H - PAD * 2)) * (LOG_MAX - LOG_MIN));
const frameOfX = (x: number, frames: number, w: number) => Math.round(clamp(((x - PAD) / (w - PAD * 2)) * (frames - 1), 0, frames - 1));

/**
 * The speed curve of a clip: a line in a logarithmic 0.25×–4× scale with points you drag. A click
 * on the line adds one, a double click (or Delete) removes it; the ends stay.
 */
export function SpeedCurveEditor({
  curve,
  frames,
  onChange,
  onRemove,
  fps,
  t,
  used,
  available,
}: {
  curve: SpeedCurve;
  frames: number;
  onChange: (curve: SpeedCurve) => void;
  onRemove: () => void;
  fps: number;
  t: T;
  /** Source seconds the curve uses, and the seconds the clip has left: a warning when it doesn't fit. */
  used: number;
  available: number;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // As wide as the inspector's column, which can be wider than the drawing's first width.
  const boxRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(W);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setW(Math.max(160, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const points = curve.points;
  const set = (next: SpeedCurve) => onChange(normalizeCurve(next.points, frames));

  const moveTo = (index: number, y: number) => {
    const speed = speedOfY(y);
    set({ points: points.map((p, i) => (i === index ? { ...p, speed } : p)) });
  };

  const addAt = (x: number) => {
    const frame = frameOfX(x, frames, w);
    if (points.some((p) => Math.abs(p.frame - frame) < 2)) return;
    // The speed the line has at that frame, so adding a point doesn't change the curve.
    const next = [...points, { frame, speed: speedAtLocal(points, frame) }].sort((a, b) => a.frame - b.frame);
    set({ points: next });
    setSelected(next.findIndex((p) => p.frame === frame));
  };

  const remove = (index: number) => {
    if (index <= 0 || index >= points.length - 1) return; // the ends stay
    set({ points: points.filter((_, i) => i !== index) });
    setSelected(null);
  };

  const chips: { key: SpeedPreset; label: string }[] = [
    { key: "speedUp", label: t.speedPresetUp },
    { key: "slowDown", label: t.speedPresetDown },
    { key: "slowToNormal", label: t.speedPresetSlowToNormal },
    { key: "normalToSlow", label: t.speedPresetNormalToSlow },
  ];
  const lines = [SPEED_MAX, 2, 1, 0.5, SPEED_MIN];
  const over = used > available + 0.05;

  return (
    <div ref={boxRef}>
      <svg
        width={w}
        height={H}
        viewBox={`0 0 ${w} ${H}`}
        tabIndex={0}
        role="application"
        aria-label={t.speedCurveLabel}
        className="rounded-[6px] border border-bg-300 bg-bg-0 outline-none focus:border-accent/70"
        onKeyDown={(e) => {
          if ((e.key === "Delete" || e.key === "Backspace") && selected !== null) {
            e.preventDefault();
            remove(selected);
          }
        }}
        onPointerMove={(e) => {
          if (dragging === null) return;
          moveTo(dragging, e.nativeEvent.offsetY);
        }}
        onPointerUp={() => setDragging(null)}
        onPointerLeave={() => setDragging(null)}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) addAt(e.nativeEvent.offsetX);
        }}
      >
        {lines.map((s) => (
          <g key={s}>
            <line x1={PAD} y1={yOf(s)} x2={w - PAD} y2={yOf(s)} stroke="var(--bg-300)" strokeWidth={s === 1 ? 1 : 0.75} opacity={s === 1 ? 0.9 : 0.55} />
            <text x={PAD + 2} y={yOf(s) - 2} fontSize={9} fill="var(--text-400)" fontFamily="ui-monospace, monospace">
              {String(s).replace(".", ",")}×
            </text>
          </g>
        ))}
        <polyline points={points.map((p) => `${xOf(p.frame, frames, w)},${yOf(p.speed)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle
            key={`${p.frame}-${i}`}
            cx={xOf(p.frame, frames, w)}
            cy={yOf(p.speed)}
            r={4}
            fill={selected === i ? "var(--accent)" : "var(--bg-0)"}
            stroke="var(--accent)"
            strokeWidth={2}
            style={{ cursor: "ns-resize" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setSelected(i);
              setDragging(i);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              remove(i);
            }}
          />
        ))}
      </svg>
      <div className="mt-0.5 flex justify-between font-mono text-[10px] tabular-nums text-text-400">
        <span>0:00</span>
        <span>{(frames / (fps || 30)).toFixed(1).replace(".", ",")} s</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-0.5">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => set(presetCurve(c.key, frames))}
            className="rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] text-text-300 hover:bg-bg-200"
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <span className={cn("text-[11.5px]", over ? "text-danger" : "text-text-400")}>
          {over ? t.speedOver.replace("{secs}", (used - available).toFixed(1).replace(".", ",")) : t.speedUsage.replace("{used}", used.toFixed(1).replace(".", ",")).replace("{total}", available.toFixed(1).replace(".", ","))}
        </span>
        <button type="button" onClick={onRemove} className="ml-auto flex items-center gap-1 text-[11.5px] text-text-400 hover:text-text-200">
          <span aria-hidden="true">×</span>
          {t.speedRemove}
        </button>
      </div>
    </div>
  );
}

/** The curve's speed at a frame, for adding a point without changing the shape. */
function speedAtLocal(points: SpeedCurve["points"], frame: number): number {
  if (!points.length) return 1;
  if (frame <= points[0].frame) return points[0].speed;
  const last = points[points.length - 1];
  if (frame >= last.frame) return last.speed;
  for (let i = 1; i < points.length; i++) {
    if (points[i].frame < frame) continue;
    const a = points[i - 1];
    const b = points[i];
    const p = (frame - a.frame) / (b.frame - a.frame || 1);
    return a.speed + (b.speed - a.speed) * p;
  }
  return last.speed;
}
