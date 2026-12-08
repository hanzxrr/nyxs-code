// How a 3D figure walks from one place to another: where its body is on each frame, and where each foot is.
// The step's phase comes from the distance walked, not from the clock, so a foot on the ground stays where it
// landed while the body goes over it, also as the figure speeds up and slows down.
import { clamp, lerp, pathAt, pathDistance, smoother, type PathKey, type Vec3 } from "./math";

export type Walk = {
  /** Metres, on the ground. */
  from: Vec3;
  to: Vec3;
  /** Frame it sets off. */
  start: number;
  /** 1 walks; under 1 strolls, over 1 hurries. */
  energy?: number;
};

/** Design units (900 = the figure's height). */
export const ANKLE_Y = 64;
/** From the ankle back to the heel and forward to the ball of the foot: what a foot turns on. */
const HEEL = 34;
const BALL = 58;

export function gait(energy = 1) {
  return {
    /** Units a foot goes ahead of the hip, and as much behind, while it is on the ground. */
    half: lerp(56, 84, clamp((energy - 0.7) / 0.6)),
    /** Share of the cycle a foot is on the ground. */
    ground: 0.62,
    /** Frames for a cycle of two steps. */
    period: lerp(36, 24, clamp((energy - 0.7) / 0.6)),
  };
}

/** Units a cycle of two steps takes the body forward: as far as a foot goes back while it's on the ground. */
export function cycleUnits(energy = 1) {
  const { half, ground } = gait(energy);
  return (2 * half) / ground;
}

/**
 * Where a foot is at `u` (0..1) of its own cycle, relative to its hip: `z` ahead, `y` the ankle over where it
 * stands, `tilt` degrees toes down, `planted` 1 while it bears the weight. It lands on the heel, rolls flat, turns
 * on the ball of the foot and swings ahead.
 */
export function footAt(u: number, energy = 1, stretch = 1) {
  const { ground } = gait(energy);
  const half = gait(energy).half * stretch;
  u = ((u % 1) + 1) % 1;
  if (u < ground) {
    const v = u / ground;
    // The spot under the ankle when the foot lies flat, going back at the body's pace.
    const flat = half * (1 - 2 * v);
    const heel = -16 * (1 - smoother(clamp(v / 0.2)));
    const toes = 34 * smoother(clamp((v - 0.62) / 0.38));
    if (toes > 0) {
      // Turning on the ball of the foot: it stays where it is and the ankle comes up round it.
      const t = (toes * Math.PI) / 180;
      return { z: flat + BALL - BALL * Math.cos(t), y: BALL * Math.sin(t), tilt: toes, planted: 1 };
    }
    const t = (-heel * Math.PI) / 180;
    return { z: flat - HEEL + HEEL * Math.cos(t), y: HEEL * Math.sin(t), tilt: heel, planted: 1 };
  }
  const v = (u - ground) / (1 - ground);
  const t0 = (34 * Math.PI) / 180;
  const from = { z: -half + BALL - BALL * Math.cos(t0), y: BALL * Math.sin(t0) };
  const to = { z: half - HEEL + HEEL * Math.cos(0.28), y: HEEL * Math.sin(0.28) };
  const e = smoother(v);
  return {
    z: lerp(from.z, to.z, e),
    // Clear of the ground in the middle of the swing.
    y: lerp(from.y, to.y, e) + Math.sin(Math.PI * v) * 20,
    tilt: lerp(34, -16, smoother(clamp(v * 1.2))),
    planted: 0,
  };
}

/** Distance (metres) walked by `t` frames after setting off, at `speed` metres a frame, easing in and out over `ramp` frames. */
function travelled(t: number, total: number, speed: number, ramp: number) {
  // A trapezoid of speed; a walk too short for both ramps only ramps.
  const r = Math.min(ramp, total / speed);
  const T = total / speed + r;
  if (t <= 0) return 0;
  if (t >= T) return total;
  if (t < r) return (speed * t * t) / (2 * r);
  if (t > T - r) return total - (speed * (T - t) ** 2) / (2 * r);
  return speed * (t - r / 2);
}

/** Frames a walk takes, ramps included. */
export function walkFrames(w: Walk, metresPerUnit: number) {
  const energy = w.energy ?? 1;
  const total = Math.hypot(w.to[0] - w.from[0], w.to[2] - w.from[2]);
  const speed = (cycleUnits(energy) * metresPerUnit) / gait(energy).period;
  return total / speed + Math.min(12, total / speed);
}

/**
 * Where a walking figure is on `frame`: its place, the way it faces, its step's phase, how much it walks (0..1) and
 * its feet (left, right) relative to their hips.
 *
 * It sets off and stops with one foot right under it and the other in the air: the stride is stretched a little so the
 * walk is a whole number of steps. The foot on the ground is never blended with standing (that would slide it); only
 * the one in the air comes down to stand beside it.
 */
export function walkAt(w: Walk, frame: number, metresPerUnit: number) {
  const energy = w.energy ?? 1;
  const dx = w.to[0] - w.from[0];
  const dz = w.to[2] - w.from[2];
  const total = Math.hypot(dx, dz);
  const { ground, period } = gait(energy);
  const natural = cycleUnits(energy) * metresPerUnit;
  const halves = Math.max(1, Math.round(total / (natural / 2)));
  const stretch = total > 0 ? total / (halves * natural / 2) : 1;
  const cycle = natural * stretch;
  const speed = cycle / period;
  const s = travelled(frame - w.start, total, speed, 12);
  const k = total > 0 ? s / total : 1;
  const edge = cycle * 0.2;
  const on = total > 0 ? smoother(clamp(s / edge)) * smoother(clamp((total - s) / edge)) : 0;
  // The right foot starts in the middle of its time on the ground.
  const phase = ground / 2 + s / cycle;
  const feet = [phase + 0.5, phase].map((u) => {
    const f = footAt(u, energy, stretch);
    return f.planted ? f : { ...f, z: f.z * on, y: f.y * on, tilt: f.tilt * on };
  });
  return {
    pos: [w.from[0] + dx * k, w.from[1], w.from[2] + dz * k] as Vec3,
    heading: total > 0 ? (Math.atan2(dx, dz) * 180) / Math.PI : 0,
    phase,
    on,
    feet,
    distance: s,
  };
}

/**
 * Walks a sampled `path` (as `direct()` passes), keeping the feet in step with the
 * metres walked along each leg so they never slide and settle cleanly when stopping.
 */
export function pathWalkAt(path: readonly PathKey[], frame: number, fps: number, metresPerUnit: number, runFrom = 2.6) {
  const pos = pathAt(path, frame);
  const before = pathAt(path, frame - 0.5);
  const after = pathAt(path, frame + 0.5);
  const dir: Vec3 = [after[0] - before[0], 0, after[2] - before[2]];
  const speed = Math.hypot(dir[0], dir[2]) * fps;
  let lookDir = dir;
  for (let f = frame; Math.hypot(lookDir[0], lookDir[2]) < 1e-4 && f > path[0].at; f -= 2) {
    const a = pathAt(path, f - 2);
    const b = pathAt(path, f);
    lookDir = [b[0] - a[0], 0, b[2] - a[2]];
  }
  const heading = Math.hypot(lookDir[0], lookDir[2]) > 1e-4 ? (Math.atan2(lookDir[0], lookDir[2]) * 180) / Math.PI : 0;
  const energy = lerp(0.75 + 0.35 * Math.min(1, speed / 1.4), 1.7, smoother(clamp((speed - runFrom + 1) / 1.6)));
  const { ground } = gait(energy);
  const s = pathDistance(path, frame);
  const total = pathDistance(path, path[path.length - 1].at);
  const natural = cycleUnits(energy) * metresPerUnit;
  const halves = Math.max(1, Math.round(total / (natural / 2)));
  const stretch = total > 0 ? total / (halves * natural / 2) : 1;
  const cycle = natural * stretch;
  const edge = cycle * 0.2;
  const on = total > 0 && speed > 0.02 ? smoother(clamp(s / edge)) * smoother(clamp((total - s) / edge)) * smoother(clamp(speed / 0.35)) : 0;
  const phase = ground / 2 + (cycle > 0 ? s / cycle : 0);
  const feet = [phase + 0.5, phase].map((u) => {
    const f = footAt(u, energy, stretch);
    return f.planted ? f : { ...f, z: f.z * on, y: f.y * on, tilt: f.tilt * on };
  });
  return { pos, heading, phase, on, feet, distance: s, energy };
}

