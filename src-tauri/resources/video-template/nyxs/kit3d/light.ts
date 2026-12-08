import { Color } from "three";
import { glide, lerp, rad, type Vec3 } from "./math";

/** The light of a moment: sun, sky, fog and colour grade together, so a scene never mixes two moods. */
export type Light = {
  /** Degrees. 0 = the sun is behind the world's far side (-z, backlight), 90 = screen right, 180 = behind the camera. */
  sunAzimuth: number;
  /** Degrees over the horizon. */
  sunElevation: number;
  sunColor: string;
  sunIntensity: number;
  /** What fills the shadows: from the sky side and from the ground side. */
  ambientSky: string;
  ambientGround: string;
  ambientIntensity: number;
  skyTop: string;
  skyMid: string;
  /** Also the fog's colour: far things melt into the sky. */
  horizon: string;
  fogNear: number;
  fogFar: number;
  /** Colour of the sun or moon disc. */
  disc: string;
  discSize: number;
  /** 0..1: how many stars show. */
  stars: number;
  /** 0..1: lamps and windows on. */
  lamps: number;
  /** Final grade. */
  exposure: number;
  saturation: number;
  contrast: number;
  /** Longest shadow of a character, in its own heights: shorter indoors, 0 when there is no sun to speak of. */
  shadowLength: number;
  shadowTint: string;
  highlightTint: string;
  vignette: number;
  bloom: number;
  /** 0..1: how much of a photographed sky (`Environment background`) shows over the painted one, and how much of its light reaches things. 1 by day, 0 at night. */
  photoSky: number;
};

export const LIGHTS = {
  day: {
    sunAzimuth: 128, sunElevation: 46, sunColor: "#fff1d6", sunIntensity: 2.15,
    ambientSky: "#b9cdfb", ambientGround: "#c9a98a", ambientIntensity: 1.32,
    skyTop: "#2f74d6", skyMid: "#6fb0ee", horizon: "#cfe6f5", fogNear: 28, fogFar: 260,
    disc: "#fff7d8", discSize: 1.6, stars: 0, lamps: 0,
    exposure: 1, saturation: 1.16, shadowLength: 1.6, contrast: 1.04, shadowTint: "#5a55a8", highlightTint: "#fff4dc", vignette: 0.12, bloom: 0.5,
    photoSky: 1,
  },
  morning: {
    sunAzimuth: 62, sunElevation: 24, sunColor: "#ffe0ae", sunIntensity: 2.1,
    ambientSky: "#c2c8f2", ambientGround: "#d8b09a", ambientIntensity: 1.25,
    skyTop: "#4f93dc", skyMid: "#a6cdea", horizon: "#ffe6c8", fogNear: 14, fogFar: 170,
    disc: "#fff0c0", discSize: 2, stars: 0, lamps: 0,
    exposure: 1.02, saturation: 1.1, shadowLength: 1.9, contrast: 1.02, shadowTint: "#6a62b4", highlightTint: "#ffeccb", vignette: 0.14, bloom: 0.6,
    photoSky: 0.9,
  },
  sunset: {
    sunAzimuth: 112, sunElevation: 17, sunColor: "#ffb16b", sunIntensity: 2.45,
    ambientSky: "#a08ce0", ambientGround: "#c2727a", ambientIntensity: 1.3,
    skyTop: "#4a3f93", skyMid: "#e0697f", horizon: "#ffc06a", fogNear: 20, fogFar: 190,
    disc: "#ffe3a0", discSize: 3.4, stars: 0.12, lamps: 0.55,
    exposure: 1, saturation: 1.08, shadowLength: 2.1, contrast: 1.05, shadowTint: "#4b3aa0", highlightTint: "#ffd9a0", vignette: 0.2, bloom: 0.75,
    photoSky: 0.45,
  },
  night: {
    sunAzimuth: 120, sunElevation: 42, sunColor: "#a9c4ff", sunIntensity: 1.15,
    ambientSky: "#6580d8", ambientGround: "#443f86", ambientIntensity: 1.5,
    skyTop: "#0b1440", skyMid: "#1c347f", horizon: "#3f65b4", fogNear: 14, fogFar: 150,
    disc: "#f2f5ff", discSize: 2.2, stars: 1, lamps: 1,
    exposure: 1.04, saturation: 1.14, shadowLength: 1.4, contrast: 1.06, shadowTint: "#1a2a86", highlightTint: "#dbe6ff", vignette: 0.26, bloom: 0.95,
    photoSky: 0,
  },
  overcast: {
    sunAzimuth: 140, sunElevation: 60, sunColor: "#e8eef5", sunIntensity: 0.85,
    ambientSky: "#c4d0dd", ambientGround: "#9a958f", ambientIntensity: 1.85,
    skyTop: "#8fa6bd", skyMid: "#b4c4d2", horizon: "#d3dce2", fogNear: 10, fogFar: 120,
    disc: "#d3dce2", discSize: 0.01, stars: 0, lamps: 0.2,
    exposure: 0.98, saturation: 0.98, shadowLength: 0, contrast: 1.02, shadowTint: "#4d6388", highlightTint: "#f0f4f6", vignette: 0.18, bloom: 0.4,
    photoSky: 0.3,
  },
  /** Rain clouds over everything: dark, cold and close. */
  storm: {
    sunAzimuth: 140, sunElevation: 58, sunColor: "#bccbe0", sunIntensity: 0.5,
    ambientSky: "#a6b6d2", ambientGround: "#817c84", ambientIntensity: 1.95,
    skyTop: "#39445c", skyMid: "#5d6c86", horizon: "#8f9db0", fogNear: 9, fogFar: 95,
    disc: "#8f9db0", discSize: 0.01, stars: 0, lamps: 0.75,
    exposure: 0.97, saturation: 0.92, shadowLength: 0, contrast: 1.06, shadowTint: "#2f3f70", highlightTint: "#dfe8f4", vignette: 0.26, bloom: 0.6,
    photoSky: 0.12,
  },
  /** For interiors (`Room`): a soft key through a window and a warm bounce. */
  indoor: {
    sunAzimuth: 118, sunElevation: 38, sunColor: "#ffe2b0", sunIntensity: 1.9,
    ambientSky: "#b7a8dd", ambientGround: "#c79a78", ambientIntensity: 1.3,
    skyTop: "#6fb0ee", skyMid: "#a9d3f2", horizon: "#e6f0f2", fogNear: 60, fogFar: 400,
    disc: "#fff7d8", discSize: 0.01, stars: 0, lamps: 0.6,
    exposure: 1, saturation: 1.12, shadowLength: 0.6, contrast: 1.04, shadowTint: "#54429a", highlightTint: "#ffeccb", vignette: 0.22, bloom: 0.6,
    photoSky: 1,
  },
} satisfies Record<string, Light>;

export type LightName = keyof typeof LIGHTS;
/** A preset, or a preset with changes: `{ preset: "day", fogFar: 90 }`. */
export type LightLook = LightName | ({ preset?: LightName } & Partial<Light>);
export type LightKey = { at: number; light: LightLook; /** Frames the change takes (default 60). */ over?: number };
export type LightPlan = LightLook | readonly LightKey[];

export function resolveLight(look: LightLook): Light {
  if (typeof look === "string") return LIGHTS[look];
  const { preset = "day", ...changes } = look;
  return { ...LIGHTS[preset], ...changes };
}

const ca = new Color();
const cb = new Color();
/** Mixes in linear light, so sunset to night doesn't pass through a muddy grey. */
export const mixHex = (a: string, b: string, t: number) =>
  t <= 0 ? a : t >= 1 ? b : `#${ca.set(a).lerp(cb.set(b), t).getHexString()}`;

export function mixLight(a: Light, b: Light, t: number): Light {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = { ...a } as Record<keyof Light, string | number>;
  for (const k of Object.keys(a) as (keyof Light)[]) {
    const x = a[k];
    const y = b[k];
    out[k] = typeof x === "number" ? lerp(x, y as number, t) : mixHex(x, y as string, t);
  }
  const turn = ((b.sunAzimuth - a.sunAzimuth + 540) % 360) - 180;
  out.sunAzimuth = a.sunAzimuth + turn * t;
  return out as Light;
}

export function lightAt(plan: LightPlan, frame: number): Light {
  if (!Array.isArray(plan)) return resolveLight(plan as LightLook);
  const keys = plan as readonly LightKey[];
  let light = resolveLight(keys[0]?.light ?? "day");
  for (let i = 1; i < keys.length; i++) {
    const t = glide(frame, keys[i].at, keys[i].over ?? 60);
    if (t > 0) light = mixLight(light, resolveLight(keys[i].light), t);
  }
  return light;
}

/** Unit vector from the ground towards the sun. */
export function sunDirection(l: Pick<Light, "sunAzimuth" | "sunElevation">): Vec3 {
  const az = rad(l.sunAzimuth);
  const el = rad(l.sunElevation);
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

/** How a character's figure stands for its shadow: the directions of its width and of its height. */
export type ShadowStand = { right: Vec3; up: Vec3; length: number };

/**
 * A character's shadow is drawn for reading, not measured: it leans away from the camera's usual side
 * (+z) more than the sun says, so it opens up instead of lying as a streak, and has a top length.
 * The figure that casts it is slanted so that the real sun throws it exactly there.
 */
export function shadowStand(l: Pick<Light, "sunAzimuth" | "sunElevation" | "shadowLength">): ShadowStand {
  const [x, y, z] = sunDirection(l);
  const flat = Math.hypot(x, z) || 1e-6;
  const natural = flat / Math.max(y, 0.05);
  const length = Math.min(natural * 1.55, Math.max(0, l.shadowLength));
  const dx = (-x / flat) * 0.5;
  const dz = -z / flat - 0.55;
  const d = Math.hypot(dx, dz) || 1e-6;
  const dir = [dx / d, dz / d];
  // As tall as it can be without its own shadow being longer than that.
  const tall = Math.min(1, length / natural);
  const fall = tall * natural;
  return {
    right: dir[1] <= 0 ? [-dir[1] * 1.12, 0, dir[0] * 1.12] : [dir[1] * 1.12, 0, -dir[0] * 1.12],
    up: [dir[0] * length - (-x / flat) * fall, tall, dir[1] * length - (-z / flat) * fall],
    length,
  };
}
