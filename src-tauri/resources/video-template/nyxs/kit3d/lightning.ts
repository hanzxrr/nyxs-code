import { mixHex, mixLight, type Light } from "./light";
import { clamp, lerp } from "./math";

/** A lightning: its light on everything, and its bolt in the sky. The thunder is a sound, some frames later. */
export type Strike = {
  at: number;
  /** Where in the picture, -1 left .. 1 right (default: from its frame). */
  x?: number;
  /** Metres away (default 110): nearer is bigger. */
  distance?: number;
  /** 0..1 how much it lights (default 1). */
  strength?: number;
  /** false: only its light, from a cloud or out of the picture. */
  bolt?: boolean;
};

// It flickers once and dies away. More flashes would hurt some eyes.
const FLICKER = [1, 0.5, 0.2, 0.85, 0.66, 0.5, 0.37, 0.27, 0.19, 0.13, 0.08, 0.04];

export const flickerAt = (since: number) => {
  if (since < 0 || since >= FLICKER.length) return 0;
  const i = Math.floor(since);
  return lerp(FLICKER[i], FLICKER[i + 1] ?? 0, since - i);
};

/** 0..1 how lit the world is by the lightning of this frame. */
export const flashAt = (strikes: readonly Strike[] | undefined, frame: number): number =>
  clamp((strikes ?? []).reduce((v, s) => Math.max(v, flickerAt(frame - s.at) * (s.strength ?? 1)), 0));

/** The light of a moment, with the lightning's. */
export function flashed(light: Light, k: number): Light {
  if (k <= 0) return light;
  const white = (hex: string, t: number) => mixHex(hex, "#e6eaff", t);
  return mixLight(
    light,
    {
      ...light, skyTop: white(light.skyTop, 0.5), skyMid: white(light.skyMid, 0.62), horizon: white(light.horizon, 0.7),
      ambientSky: white(light.ambientSky, 0.85), ambientGround: white(light.ambientGround, 0.5), ambientIntensity: light.ambientIntensity + 1.75,
      exposure: light.exposure + 0.2, bloom: light.bloom + 0.25, stars: light.stars * 0.3,
    },
    k,
  );
}
