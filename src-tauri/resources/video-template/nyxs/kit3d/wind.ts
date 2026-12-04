// One wind for the whole place: gusts cross it, so what is near moves together and the rest a little later.
// A pure function of the frame and the place. `GUST_GLSL` is the same wind for what moves on the graphics card.
import { keyAt, lerp, smoother } from "./math";

/** 0 still, 0.3 a breeze (default), 1 a strong wind, 2 a storm. */
export type WindKey = { at: number; strength: number; /** Frames to reach it (default 45). */ over?: number };
export type WindPlan = number | readonly WindKey[];

/** Where it goes, flat on the ground. */
export type Wind = { strength: number; dir: readonly [number, number] };

export const BREEZE = 0.3;

export function windStrength(plan: WindPlan, frame: number): number {
  if (typeof plan === "number") return Math.max(0, plan);
  if (!plan.length) return 0;
  const { key, prev, since } = keyAt(plan, frame);
  const to = Math.max(0, key.strength);
  return prev && since >= 0 ? lerp(Math.max(0, prev.strength), to, smoother(since / Math.max(1, key.over ?? 45))) : to;
}

/** `to` in degrees: 0 goes towards +x (screen right for the usual camera), 90 away from the camera. */
export const windOf = (plan: WindPlan, to: number, frame: number): Wind => ({
  strength: windStrength(plan, frame),
  dir: [Math.cos((to * Math.PI) / 180), -Math.sin((to * Math.PI) / 180)],
});

/** At a place: `lean` is how much it pushes, always along its way; `flutter` goes both ways, different for each `seed`. */
export function windAt(wind: Wind, frame: number, x: number, z: number, seed = 0): { lean: number; flutter: number } {
  const t = frame / 30;
  const along = x * wind.dir[0] + z * wind.dir[1];
  const gust = 0.5 + 0.3 * Math.sin(t * 0.83 - along * 0.22) + 0.2 * Math.sin(t * 1.9 - along * 0.41 + 1.3);
  return {
    lean: wind.strength * (0.35 + 0.65 * gust),
    flutter: wind.strength * (0.4 + 0.6 * gust) * (0.6 * Math.sin(t * 5.1 - along * 0.9 + seed * 2.4) + 0.4 * Math.sin(t * 7.7 + seed * 4.1)),
  };
}

export const GUST_GLSL = /* glsl */ `
uniform float windTime;
uniform float windStrength;
uniform vec2 windDir;
vec2 windAt(vec2 p, float seed) {
  float along = dot(p, windDir);
  float gust = 0.5 + 0.3 * sin(windTime * 0.83 - along * 0.22) + 0.2 * sin(windTime * 1.9 - along * 0.41 + 1.3);
  return windStrength * vec2(0.35 + 0.65 * gust, (0.4 + 0.6 * gust) * (0.6 * sin(windTime * 5.1 - along * 0.9 + seed * 2.4) + 0.4 * sin(windTime * 7.7 + seed * 4.1)));
}`;
