import { VideoToolError, requireClip, requireComp, type EditResult } from "./agentEdits";
import * as ops from "./timelineOps";
import { resolveAnimatable, resolveTransform, type Animatable, type Clip, type ClipType, type Composition, type Easing, type Keyframe, type ResolvedTransform, type Timeline, type Transform } from "./timelineSchema";

// Camera moves for ordinary clips, as keyframes on the clip's transform (and its opacity for an
// exit). The media bin's Motion tab and the agent's `keyframe` {action: "preset"} both call
// `motionTransform`, so the same preset on the same clip gives the same keyframes. No randomness:
// shakes and the handheld drift come from fixed seeds. Moves that repeat (breathing, sway, orbit)
// put keyframes only on their turning points, eased, so a long clip doesn't get thousands.
// 3D scenes have their own camera in the kit and aren't offered these.

export const MOTION_CATEGORIES = ["zoom", "pan", "rotation", "shake", "rhythm", "in-out"] as const;
export type MotionCategory = (typeof MOTION_CATEGORIES)[number];

export const MOTION_PRESET_LIST = [
  { id: "push-in", category: "zoom" },
  { id: "pull-out", category: "zoom" },
  { id: "punch-zoom", category: "zoom" },
  { id: "zoom-point", category: "zoom" },
  { id: "zoom-rotate", category: "zoom" },
  { id: "pan-right", category: "pan" },
  { id: "pan-left", category: "pan" },
  { id: "tilt-up", category: "pan" },
  { id: "tilt-down", category: "pan" },
  { id: "pan-diagonal", category: "pan" },
  { id: "ken-burns", category: "pan" },
  { id: "drift", category: "pan" },
  { id: "orbit", category: "pan" },
  { id: "dutch-tilt", category: "rotation" },
  { id: "sway", category: "rotation" },
  { id: "shake-soft", category: "shake" },
  { id: "shake", category: "shake" },
  { id: "shake-hard", category: "shake" },
  { id: "earthquake", category: "shake" },
  { id: "handheld", category: "shake" },
  { id: "breathe", category: "rhythm" },
  { id: "heartbeat", category: "rhythm" },
  { id: "slam-in", category: "in-out" },
  { id: "pop-in", category: "in-out" },
  { id: "drop-in", category: "in-out" },
  { id: "zoom-exit", category: "in-out" },
] as const satisfies readonly { id: string; category: MotionCategory }[];

export const MOTION_PRESETS = MOTION_PRESET_LIST.map((p) => p.id);
export type MotionPreset = (typeof MOTION_PRESET_LIST)[number]["id"];

/** The moves the editor had before this version; the others carry a "new" badge. */
export const OLD_MOTION_PRESETS: readonly MotionPreset[] = ["push-in", "pull-out", "pan-right", "pan-left", "tilt-up", "ken-burns", "shake", "punch-zoom"];

export const motionCategory = (p: MotionPreset): MotionCategory => MOTION_PRESET_LIST.find((m) => m.id === p)!.category;

/** Clip types a camera move makes sense on. */
export const MOTION_CLIP_TYPES: readonly ClipType[] = ["video", "image", "text", "shape"];

export const isMotionPreset = (v: unknown): v is MotionPreset => typeof v === "string" && (MOTION_PRESETS as readonly string[]).includes(v);
export const takesMotion = (clip: Clip) => MOTION_CLIP_TYPES.includes(clip.type);

/** Frames the punch zoom takes to land, at 30 fps. */
export const PUNCH_FRAMES = 4;
/** The shake moves every this many frames, at 30 fps. */
export const SHAKE_STEP = 2;
const SHAKE_SEED = 7;
const HANDHELD_SEED = 11;
export const MAX_AMOUNT = 3;
/** How long a shake lasts unless told: an impact, not a whole shot of keyframes every 2 frames. */
export const SHAKE_SECONDS = 2;
const MAX_SHAKE_SECONDS = 10;
/** The shakes: frames between moves (at 30 fps), reach as a share of the frame, and the enlargement hiding the edges. */
const SHAKES = {
  "shake-soft": { step: 2, ax: 0.01, ay: 0.01, grow: 0.02 },
  shake: { step: 2, ax: 0.02, ay: 0.02, grow: 0.04 },
  "shake-hard": { step: 2, ax: 0.04, ay: 0.04, grow: 0.08 },
  earthquake: { step: 3, ax: 0.015, ay: 0.04, grow: 0.09 },
} as const;
const isShake = (p: MotionPreset): p is keyof typeof SHAKES => p in SHAKES;

const round = (v: number) => Math.round(v * 1000) / 1000;
const kf = (frame: number, value: number, easing?: Easing): Keyframe<number> => ({ frame, value: round(value), ...(easing ? { easing } : {}) });
const ease = (from: number, to: number, last: number, easing: Easing = "ease-in-out") => ({ keyframes: [kf(0, from, easing), kf(last, to)] });

/** The next value of a fixed sequence, in [0, 1). */
function nextRandom(s: { v: number }): number {
  s.v = (s.v * 9301 + 49297) % 233280;
  return s.v / 233280;
}

/** A back-and-forth around `v`: eased turning points every `half` frames, from `phase` (0 to 1 of a half). */
function swing(v: number, reach: number, half: number, last: number, phase = 0): Animatable<number> {
  const keys = [kf(0, v, "ease-in-out")];
  let sign = 1;
  for (let f = Math.round(half * (0.5 + phase)); f <= last; f += half) {
    if (f > keys[keys.length - 1].frame) keys.push(kf(f, v + sign * reach, "ease-in-out"));
    sign = -sign;
  }
  return keys.length > 1 ? { keyframes: keys } : v;
}

export type MotionOptions = {
  amount?: number;
  /** Clip frame a punch zoom lands on, a shake starts at. */
  at?: number;
  /** How long a shake lasts (the rest of the clip by default). */
  shakeFrames?: number;
  /** The point a zoom-point keeps still, in composition px (its centre by default). */
  point?: { x: number; y: number };
};

/**
 * The transform a preset gives a clip of `durationInFrames`, from its `base` (the transform at its
 * first frame). Anchor stays; rotation stays unless the move turns. `amount` scales the move.
 */
export function motionTransform(
  preset: MotionPreset,
  base: ResolvedTransform,
  durationInFrames: number,
  comp: Pick<Composition, "width" | "height"> & { fps?: number },
  opts: MotionOptions = {},
): Transform {
  const a = opts.amount ?? 1;
  const last = Math.max(1, durationInFrames - 1);
  const { x, y, scale: s, rotation: r } = base;
  const W = comp.width;
  const H = comp.height;
  const fr = (n: number) => Math.max(1, Math.round((n * (comp.fps ?? 30)) / 30));
  const keep = { rotation: r, anchor: base.anchor };
  if (isShake(preset)) {
    const k = SHAKES[preset];
    const step = fr(k.step);
    const seed = { v: SHAKE_SEED };
    const start = Math.max(0, Math.min(last - 1, Math.round(opts.at ?? 0)));
    const end = Math.min(last, start + Math.max(step, Math.round(opts.shakeFrames ?? last)));
    // Still on its first and last keyframe, so it holds its place before and after the shake.
    const xs: Keyframe<number>[] = [kf(start, x)];
    const ys: Keyframe<number>[] = [kf(start, y)];
    for (let f = start + step; f < end; f += step) {
      xs.push(kf(f, x + (nextRandom(seed) - 0.5) * 2 * k.ax * W * a));
      ys.push(kf(f, y + (nextRandom(seed) - 0.5) * 2 * k.ay * H * a));
    }
    xs.push(kf(end, x));
    ys.push(kf(end, y));
    return { x: { keyframes: xs }, y: { keyframes: ys }, scale: round(s * (1 + k.grow * a)), ...keep };
  }
  switch (preset) {
    case "push-in":
      return { x, y, scale: ease(s, s * (1 + 0.08 * a), last), ...keep };
    case "pull-out":
      return { x, y, scale: ease(s * (1 + 0.08 * a), s, last), ...keep };
    case "punch-zoom": {
      const at = Math.max(0, Math.min(last - 1, Math.round(opts.at ?? 0)));
      const land = Math.min(last, at + fr(PUNCH_FRAMES));
      return { x, y, scale: { keyframes: [kf(at, s, "ease-out"), kf(land, s * (1 + 0.25 * a))] }, ...keep };
    }
    case "zoom-point": {
      // Scaling about the clip's centre moves the point; moving the centre away from it keeps it still.
      const f = 1 + 0.5 * a;
      const p = opts.point ?? { x: W / 2, y: H / 2 };
      return { x: ease(x, p.x + (x - p.x) * f, last), y: ease(y, p.y + (y - p.y) * f, last), scale: ease(s, s * f, last), ...keep };
    }
    case "zoom-rotate":
      return { x, y, scale: ease(s, s * (1 + 0.1 * a), last), rotation: ease(r, r + 3 * a, last), anchor: base.anchor };
    // A pan or tilt shows a moving window on a picture enlarged enough that its edges stay out.
    case "pan-right":
      return { x: ease(x + 0.04 * W * a, x - 0.04 * W * a, last), y, scale: round(s * (1 + 0.12 * a)), ...keep };
    case "pan-left":
      return { x: ease(x - 0.04 * W * a, x + 0.04 * W * a, last), y, scale: round(s * (1 + 0.12 * a)), ...keep };
    case "tilt-up":
      // The camera rises, so the picture goes down.
      return { x, y: ease(y - 0.04 * H * a, y + 0.04 * H * a, last), scale: round(s * (1 + 0.12 * a)), ...keep };
    case "tilt-down":
      return { x, y: ease(y + 0.04 * H * a, y - 0.04 * H * a, last), scale: round(s * (1 + 0.12 * a)), ...keep };
    case "pan-diagonal":
      return { x: ease(x + 0.03 * W * a, x - 0.03 * W * a, last), y: ease(y + 0.03 * H * a, y - 0.03 * H * a, last), scale: round(s * (1 + 0.12 * a)), ...keep };
    case "ken-burns":
      return { x: ease(x, x - 0.03 * W * a, last), y: ease(y, y - 0.02 * H * a, last), scale: ease(s, s * (1 + 0.15 * a), last), ...keep };
    case "drift":
      // Two slow swings out of step: never quite repeats in a shot.
      return { x: swing(x, 0.015 * W * a, fr(75), last), y: swing(y, 0.012 * H * a, fr(105), last, 0.3), scale: round(s * (1 + 0.05 * a)), ...keep };
    case "orbit":
      // x and y a quarter turn apart trace a circle, one turn every 4 s.
      return { x: swing(x, 0.02 * W * a, fr(60), last), y: swing(y, 0.02 * H * a, fr(60), last, 0.5), scale: round(s * (1 + 0.1 * a)), ...keep };
    case "dutch-tilt":
      return { x, y, scale: round(s * (1 + 0.15 * a)), rotation: round(r - 5 * a), anchor: base.anchor };
    case "sway":
      return { x, y, scale: round(s * (1 + 0.06 * a)), rotation: swing(r, 2 * a, fr(45), last), anchor: base.anchor };
    case "handheld": {
      // Eased steps to fixed-seed points: a held camera's slow wander.
      const seed = { v: HANDHELD_SEED };
      const step = fr(20);
      const walk = (v: number, reach: number) => {
        const keys = [kf(0, v, "ease-in-out")];
        for (let f = step; f <= last; f += step) keys.push(kf(f, v + (nextRandom(seed) - 0.5) * 2 * reach, "ease-in-out"));
        return keys.length > 1 ? { keyframes: keys } : v;
      };
      return { x: walk(x, 0.008 * W * a), y: walk(y, 0.008 * H * a), scale: round(s * (1 + 0.04 * a)), rotation: walk(r, 0.5 * a), anchor: base.anchor };
    }
    case "breathe": {
      // In and out every 3 s, from its own size.
      const keys = [kf(0, s, "ease-in-out")];
      for (let f = fr(45), up = true; f <= last; f += fr(45), up = !up) keys.push(kf(f, up ? s * (1 + 0.03 * a) : s, "ease-in-out"));
      return { x, y, scale: keys.length > 1 ? { keyframes: keys } : s, ...keep };
    }
    case "heartbeat": {
      // Two beats a second: up, back, a bigger one, back, rest.
      const beat = fr(30);
      const keys = [kf(0, s, "ease-out")];
      for (let b = 0; b * beat <= last; b++) {
        const o = b * beat;
        for (const [d, g] of [[3, 0.04], [6, 0], [9, 0.06], [15, 0]] as const) {
          const f = o + fr(d);
          if (f <= last) keys.push(kf(f, s * (1 + g * a), "ease-out"));
        }
      }
      return { x, y, scale: { keyframes: keys }, ...keep };
    }
    case "slam-in":
      return { x, y: { keyframes: [kf(0, y - H * a, "spring"), kf(Math.min(last, fr(12)), y)] }, scale: s, ...keep };
    case "pop-in":
      return { x, y, scale: { keyframes: [kf(0, s * 0.01, "spring"), kf(Math.min(last, fr(12)), s)] }, ...keep };
    case "drop-in":
      return { x, y: { keyframes: [kf(0, y - 0.3 * H * a, "spring"), kf(Math.min(last, fr(18)), y)] }, scale: s, ...keep };
    case "zoom-exit": {
      const from = Math.max(0, last - fr(12));
      return { x, y, scale: { keyframes: [kf(from, s, "ease-in"), kf(last, s * (1 + 0.4 * a))] }, ...keep };
    }
  }
}

/** The opacity a preset sets, when it fades (the exit): from the clip's own at its first frame. */
export function motionOpacity(preset: MotionPreset, baseOpacity: number, durationInFrames: number, fps = 30): Animatable<number> | undefined {
  if (preset !== "zoom-exit") return undefined;
  const last = Math.max(1, durationInFrames - 1);
  return { keyframes: [kf(Math.max(0, last - Math.max(1, Math.round((12 * fps) / 30))), baseOpacity, "ease-in"), kf(last, 0)] };
}

/** Puts a preset on a clip, replacing the keyframes of the values it moves. */
export function applyMotionPreset(
  tl: Timeline,
  compId: string,
  input: { clip_id?: unknown; preset?: unknown; amount?: unknown; frame?: unknown; seconds?: unknown; point?: unknown },
): EditResult {
  const comp = requireComp(tl, compId);
  const loc = requireClip(comp, input.clip_id);
  const clip = loc.clip;
  if (loc.track.locked) throw new VideoToolError(`Track "${loc.track.name}" (${loc.track.id}) is locked. Unlock it first, if the user wants it edited.`);
  if (!isMotionPreset(input.preset)) throw new VideoToolError(`preset must be one of ${MOTION_PRESETS.join(", ")}, got ${JSON.stringify(input.preset)}.`);
  if (!takesMotion(clip)) {
    throw new VideoToolError(`"${clip.id}" is ${clip.type}: camera presets go on ${MOTION_CLIP_TYPES.join(", ")} clips${clip.type === "scene" ? " (a 3D scene moves its own camera)" : ""}.`);
  }
  const amount = input.amount === undefined ? 1 : Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) throw new VideoToolError(`amount must be above 0 and at most ${MAX_AMOUNT}, got ${JSON.stringify(input.amount)}.`);
  const at = input.frame === undefined || input.frame === null ? undefined : Number(input.frame);
  if (at !== undefined && (!Number.isFinite(at) || at < 0 || at >= clip.durationInFrames)) {
    throw new VideoToolError(`frame is relative to the clip's start: "${clip.id}" takes 0 to ${clip.durationInFrames - 1}, got ${JSON.stringify(input.frame)}.`);
  }
  const seconds = input.seconds === undefined || input.seconds === null ? SHAKE_SECONDS : Number(input.seconds);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_SHAKE_SECONDS) throw new VideoToolError(`seconds must be above 0 and at most ${MAX_SHAKE_SECONDS}, got ${JSON.stringify(input.seconds)}.`);
  let point: { x: number; y: number } | undefined;
  if (input.point !== undefined && input.point !== null) {
    const p = input.point as { x?: unknown; y?: unknown };
    if (typeof p !== "object" || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) throw new VideoToolError(`point must be {x, y} in composition px, got ${JSON.stringify(input.point)}.`);
    point = { x: Number(p.x), y: Number(p.y) };
  }
  const base = resolveTransform(clip.transform, 0, comp);
  const transform = motionTransform(input.preset, base, clip.durationInFrames, comp, { amount, at, shakeFrames: Math.round(seconds * comp.fps), point });
  const opacity = motionOpacity(input.preset, clip.opacity === undefined ? 1 : resolveAnimatable(clip.opacity, 0), clip.durationInFrames, comp.fps);
  const timeline = ops.updateClip(tl, compId, clip.id, { transform, ...(opacity ? { opacity } : {}) } as Partial<Clip>);
  const landed = input.preset === "punch-zoom" && typeof transform.scale === "object" ? transform.scale.keyframes : null;
  const shook = isShake(input.preset) && typeof transform.x === "object" ? transform.x.keyframes : null;
  return {
    timeline,
    clipIds: [clip.id],
    message: `Camera move ${input.preset}${amount !== 1 ? ` ×${amount}` : ""} on "${clip.id}" over its ${clip.durationInFrames} frames${landed ? `, zooming from clip frame ${landed[0].frame} to ${landed[1].frame}` : ""}${shook ? `, shaking from clip frame ${shook[0].frame} to ${shook[shook.length - 1].frame} (pass seconds for longer, frame to start elsewhere)` : ""}: it replaced the keyframes of transform.x, y, scale and rotation${opacity ? " and opacity" : ""}.`,
  };
}
