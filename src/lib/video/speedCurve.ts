/** A clip's speed curve: the speed at its start and end, and points between them. The editor, the
 *  player and the render all read the same table, so the frame shown at N is `trimStart +
 *  sourceFrames(points)[N]` everywhere. */

import { speedAtFrame, speedCurveFrames, type SpeedCurve, type SpeedPoint } from "./timelineSchema";

export type { SpeedCurve, SpeedPoint };
export { speedAtFrame as speedAt };

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Sorted, inside the clip, with a point at each end: what gets saved. */
export function normalizeCurve(points: SpeedPoint[], frames: number): SpeedCurve {
  const last = Math.max(1, frames - 1);
  const clean = points
    .map((p) => ({ frame: clamp(Math.round(p.frame), 0, last), speed: clamp(p.speed, SPEED_MIN, SPEED_MAX) }))
    .sort((a, b) => a.frame - b.frame || a.speed - b.speed)
    .filter((p, i, all) => i === all.length - 1 || p.frame !== all[i + 1].frame);
  if (!clean.length) return { points: [{ frame: 0, speed: 1 }, { frame: last, speed: 1 }] };
  if (clean[0].frame !== 0) clean.unshift({ frame: 0, speed: clean[0].speed });
  if (clean[clean.length - 1].frame !== last) clean.push({ frame: last, speed: clean[clean.length - 1].speed });
  return { points: clean };
}

export interface SpeedTable {
  /** The speed at each frame of the clip. */
  speeds: number[];
  /** How many source frames have played before each frame (and, at the end, in total): the
   *  cumulative sum the render and the player both seek with. */
  source: number[];
}

export function speedTable(curve: SpeedCurve, frames: number): SpeedTable {
  const n = Math.max(1, frames);
  const speeds: number[] = new Array(n);
  const source: number[] = new Array(n + 1);
  source[0] = 0;
  for (let f = 0; f < n; f++) {
    speeds[f] = speedAtFrame(curve.points, f);
    source[f + 1] = source[f] + speeds[f];
  }
  return { speeds, source };
}

/** Source frames the curve consumes: with a flat curve, the clip's own frames. */
export function curveUsage(curve: SpeedCurve, frames: number): number {
  return speedCurveFrames(curve, frames);
}

/**
 * The curve and clip length that fit the source left after the trim (`available` frames). A curve
 * that would read past the end of the file shortens the clip, as speeding up does in any editor,
 * and keeps its shape: its points move with the new length. Without that the timeline was invalid
 * and the player showed an error ("Acelerar" on a clip that already used its whole file).
 */
export function fitSpeedCurve(curve: SpeedCurve, frames: number, available: number): { curve: SpeedCurve; frames: number } {
  const usage = curveUsage(curve, frames);
  if (!(available > 0) || usage <= available) return { curve, frames };
  const lastOld = Math.max(1, frames - 1);
  const scaled = (n: number) => normalizeCurve(curve.points.map((p) => ({ frame: (p.frame * Math.max(1, n - 1)) / lastOld, speed: p.speed })), n);
  // The average speed doesn't change when the curve is stretched, so the length scales with what's left.
  let n = Math.max(1, Math.floor((frames * available) / usage));
  let fitted = scaled(n);
  while (n > 1 && curveUsage(fitted, n) > available) fitted = scaled(--n);
  return { curve: fitted, frames: n };
}

export type SpeedPreset = "speedUp" | "slowDown" | "slowToNormal" | "normalToSlow";

export const SPEED_PRESETS: SpeedPreset[] = ["speedUp", "slowDown", "slowToNormal", "normalToSlow"];

/** A whole curve from a preset, with its ends on the clip's first and last frames. */
export function presetCurve(preset: SpeedPreset, frames: number): SpeedCurve {
  const last = Math.max(1, frames - 1);
  const points: SpeedPoint[] =
    preset === "speedUp"
      ? [{ frame: 0, speed: 0.5 }, { frame: last, speed: 2 }]
      : preset === "slowDown"
        ? [{ frame: 0, speed: 2 }, { frame: last, speed: 0.5 }]
        : preset === "slowToNormal"
          ? [{ frame: 0, speed: 0.4 }, { frame: last, speed: 1 }]
          : [{ frame: 0, speed: 1 }, { frame: last, speed: 0.4 }];
  return { points };
}

/** The curve to show when the user switches from a fixed speed: flat, so nothing changes until
 *  a point is moved. */
export function defaultCurve(frames: number): SpeedCurve {
  const last = Math.max(1, frames - 1);
  return { points: [{ frame: 0, speed: 1 }, { frame: last, speed: 1 }] };
}

/** The curve as the agent and the file accept it: `[[frame, speed], …]`. */
export function curveFromPairs(pairs: unknown[], frames: number): SpeedCurve | null {
  const points: SpeedPoint[] = [];
  for (const p of pairs) {
    if (!Array.isArray(p) || p.length < 2) return null;
    const [frame, speed] = p as [unknown, unknown];
    if (typeof frame !== "number" || typeof speed !== "number" || !Number.isFinite(frame) || !Number.isFinite(speed)) return null;
    points.push({ frame, speed });
  }
  return points.length ? normalizeCurve(points, frames) : null;
}
