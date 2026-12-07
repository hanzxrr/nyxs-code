import { VideoToolError, requireClip, requireComp, type EditResult } from "./agentEdits";
import * as ops from "./timelineOps";
import { resolveTransform, type Clip, type ClipType, type Composition, type Easing, type Keyframe, type ResolvedTransform, type Timeline, type Transform } from "./timelineSchema";

// Camera moves for ordinary clips, as keyframes on the clip's transform. The media bin's Motion
// tab and the agent's `keyframe` {action: "preset"} both call `motionTransform`, so the same preset
// on the same clip gives the same keyframes. No randomness: the shake comes from a fixed seed.
// 3D scenes have their own camera in the kit and aren't offered these.

export const MOTION_PRESETS = ["push-in", "pull-out", "pan-right", "pan-left", "tilt-up", "ken-burns", "shake", "punch-zoom"] as const;
export type MotionPreset = (typeof MOTION_PRESETS)[number];

/** Clip types a camera move makes sense on. */
export const MOTION_CLIP_TYPES: readonly ClipType[] = ["video", "image", "text", "shape"];

export const isMotionPreset = (v: unknown): v is MotionPreset => typeof v === "string" && (MOTION_PRESETS as readonly string[]).includes(v);
export const takesMotion = (clip: Clip) => MOTION_CLIP_TYPES.includes(clip.type);

/** Frames the punch zoom takes to land. */
export const PUNCH_FRAMES = 4;
/** The shake moves every this many frames. */
export const SHAKE_STEP = 2;
const SHAKE_SEED = 7;
export const MAX_AMOUNT = 3;
/** How long a shake lasts unless told: an impact, not a whole shot of keyframes every 2 frames. */
export const SHAKE_SECONDS = 2;
const MAX_SHAKE_SECONDS = 10;

const round = (v: number) => Math.round(v * 1000) / 1000;
const kf = (frame: number, value: number, easing?: Easing): Keyframe<number> => ({ frame, value: round(value), ...(easing ? { easing } : {}) });
const ease = (from: number, to: number, last: number, easing: Easing = "ease-in-out") => ({ keyframes: [kf(0, from, easing), kf(last, to)] });

/** The next value of the shake's fixed sequence, in [0, 1). */
function nextRandom(s: { v: number }): number {
  s.v = (s.v * 9301 + 49297) % 233280;
  return s.v / 233280;
}

/**
 * The transform a preset gives a clip of `durationInFrames`, from its `base` (the transform at its
 * first frame). Rotation and anchor stay as they are. `amount` scales the move (1 = the default);
 * `at` is the clip frame a punch zoom lands on or a shake starts at; `shakeFrames` how long the
 * shake lasts (the rest of the clip by default), after which the picture is still again.
 */
export function motionTransform(
  preset: MotionPreset,
  base: ResolvedTransform,
  durationInFrames: number,
  comp: Pick<Composition, "width" | "height">,
  opts: { amount?: number; at?: number; shakeFrames?: number } = {},
): Transform {
  const a = opts.amount ?? 1;
  const last = Math.max(1, durationInFrames - 1);
  const { x, y, scale: s } = base;
  const W = comp.width;
  const H = comp.height;
  const keep = { rotation: base.rotation, anchor: base.anchor };
  switch (preset) {
    case "push-in":
      return { x, y, scale: ease(s, s * (1 + 0.08 * a), last), ...keep };
    case "pull-out":
      return { x, y, scale: ease(s * (1 + 0.08 * a), s, last), ...keep };
    // A pan or tilt shows a moving window on a picture enlarged enough that its edges stay out.
    case "pan-right":
      return { x: ease(x + 0.04 * W * a, x - 0.04 * W * a, last), y, scale: round(s * (1 + 0.12 * a)), ...keep };
    case "pan-left":
      return { x: ease(x - 0.04 * W * a, x + 0.04 * W * a, last), y, scale: round(s * (1 + 0.12 * a)), ...keep };
    case "tilt-up":
      // The camera rises, so the picture goes down.
      return { x, y: ease(y - 0.04 * H * a, y + 0.04 * H * a, last), scale: round(s * (1 + 0.12 * a)), ...keep };
    case "ken-burns":
      return { x: ease(x, x - 0.03 * W * a, last), y: ease(y, y - 0.02 * H * a, last), scale: ease(s, s * (1 + 0.15 * a), last), ...keep };
    case "shake": {
      const seed = { v: SHAKE_SEED };
      const start = Math.max(0, Math.min(last - 1, Math.round(opts.at ?? 0)));
      const end = Math.min(last, start + Math.max(SHAKE_STEP, Math.round(opts.shakeFrames ?? last)));
      // Still on its first and last keyframe, so it holds its place before and after the shake.
      const xs: Keyframe<number>[] = [kf(start, x)];
      const ys: Keyframe<number>[] = [kf(start, y)];
      for (let f = start + SHAKE_STEP; f < end; f += SHAKE_STEP) {
        xs.push(kf(f, x + (nextRandom(seed) - 0.5) * 0.04 * W * a));
        ys.push(kf(f, y + (nextRandom(seed) - 0.5) * 0.04 * H * a));
      }
      xs.push(kf(end, x));
      ys.push(kf(end, y));
      return { x: { keyframes: xs }, y: { keyframes: ys }, scale: round(s * (1 + 0.04 * a)), ...keep };
    }
    case "punch-zoom": {
      const at = Math.max(0, Math.min(last - 1, Math.round(opts.at ?? 0)));
      const land = Math.min(last, at + PUNCH_FRAMES);
      return { x, y, scale: { keyframes: [kf(at, s, "ease-out"), kf(land, s * (1 + 0.25 * a))] }, ...keep };
    }
  }
}

/** Puts a preset on a clip, replacing the keyframes of the transform values it moves. */
export function applyMotionPreset(tl: Timeline, compId: string, input: { clip_id?: unknown; preset?: unknown; amount?: unknown; frame?: unknown; seconds?: unknown }): EditResult {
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
  const base = resolveTransform(clip.transform, 0, comp);
  const transform = motionTransform(input.preset, base, clip.durationInFrames, comp, { amount, at, shakeFrames: Math.round(seconds * comp.fps) });
  const timeline = ops.updateClip(tl, compId, clip.id, { transform } as Partial<Clip>);
  const landed = input.preset === "punch-zoom" && typeof transform.scale === "object" ? transform.scale.keyframes : null;
  const shook = input.preset === "shake" && typeof transform.x === "object" ? transform.x.keyframes : null;
  return {
    timeline,
    clipIds: [clip.id],
    message: `Camera move ${input.preset}${amount !== 1 ? ` ×${amount}` : ""} on "${clip.id}" over its ${clip.durationInFrames} frames${landed ? `, zooming from clip frame ${landed[0].frame} to ${landed[1].frame}` : ""}${shook ? `, shaking from clip frame ${shook[0].frame} to ${shook[shook.length - 1].frame} (pass seconds for longer, frame to start elsewhere)` : ""}: it replaced the keyframes of transform.x, y and scale.`,
  };
}
