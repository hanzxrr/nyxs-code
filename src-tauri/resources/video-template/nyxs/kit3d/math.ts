import { random } from "remotion";

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
/** A fixed point, or one that depends on the frame (to follow something that moves). */
export type Point = Vec3 | ((frame: number) => Vec3);

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const rad = (deg: number) => (deg * Math.PI) / 180;

/** Slow start, slow end, no jolt in speed: the curve every move of the kit uses. */
export const smoother = (t: number) => {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** 0 before `at`, 1 from `at + over` on, eased in between. */
export const glide = (frame: number, at: number, over: number) =>
  over <= 0 ? (frame >= at ? 1 : 0) : smoother((frame - at) / over);

/** 0..1, the same for the same seed on every machine and frame. */
export const rnd = (...seed: (string | number)[]) => random(seed.join("|"));
/** -1..1 */
export const rnd1 = (...seed: (string | number)[]) => rnd(...seed) * 2 - 1;

export const pointAt = (p: Point, frame: number): Vec3 => (typeof p === "function" ? p(frame) : p);
export const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export type PathKey = {
  /** Frame at which the walker is at `pos`. */
  at: number;
  pos: Vec3;
  /** "ease" (default) starts and stops softly; "linear" keeps one speed, for joining legs of a long walk. */
  ease?: "ease" | "linear";
};

export function pathAt(path: readonly PathKey[], frame: number): Vec3 {
  if (path.length === 0) return [0, 0, 0];
  if (frame <= path[0].at) return path[0].pos;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (frame < b.at) {
      const t = (frame - a.at) / Math.max(1, b.at - a.at);
      // Half linear, half eased: a pure ease would make the feet skate at both ends.
      const s = b.ease === "linear" ? t : lerp(t, t * t * (3 - 2 * t), 0.7);
      return lerp3(a.pos, b.pos, s);
    }
  }
  return path[path.length - 1].pos;
}

/** Metres walked along the path up to `frame` (whole path kept, so it is exact on any frame). */
export function pathDistance(path: readonly PathKey[], frame: number): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) {
    if (frame >= path[i].at) d += dist3(path[i - 1].pos, path[i].pos);
    else if (frame > path[i - 1].at) return d + dist3(path[i - 1].pos, pathAt(path, frame));
    else return d;
  }
  return d;
}

/** The last key at or before `frame`, with how long ago it started. */
export function keyAt<T extends { at: number }>(keys: readonly T[], frame: number): { key: T; prev: T | null; since: number } {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].at <= frame) i++;
  return { key: keys[i], prev: i > 0 ? keys[i - 1] : null, since: frame - keys[i].at };
}
