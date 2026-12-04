// What a character of the kit can be doing: faces and poses as plain numbers, so any two can be mixed
// and the blends, steps and blinks are pure functions of the frame.
import { clamp, lerp, rnd, smoother } from "./math";

/** 0..1 values unless said otherwise. */
export type Face = {
  eyeOpen: number;
  /** Size of the pupils, 1 normal. */
  pupil: number;
  /** Size of the whites, 1 normal. */
  eye: number;
  /** How far the brows are from the eyes, -1 low .. 1 high. */
  brow: number;
  /** -1 sad (inner ends up) .. 1 angry (inner ends down). */
  browTilt: number;
  /** Only one brow up. */
  browSkew: number;
  /** -1 down .. 1 smile. */
  mouth: number;
  /** 0 a line .. 1 wide open. */
  mouthOpen: number;
  mouthWidth: number;
  teeth: number;
  sweat: number;
  tears: number;
  blush: number;
  /** Eyes closed as happy arcs. */
  arcs: number;
  /** Crosses instead of eyes. */
  out: number;
  hearts: number;
};

const FACE: Face = {
  eyeOpen: 1, pupil: 1, eye: 1, brow: 0, browTilt: 0, browSkew: 0, mouth: 0.15, mouthOpen: 0, mouthWidth: 0.5, teeth: 0,
  sweat: 0, tears: 0, blush: 0, arcs: 0, out: 0, hearts: 0,
};
const face = (f: Partial<Face>): Face => ({ ...FACE, ...f });

export const EXPRESSIONS = {
  neutral: face({}),
  happy: face({ mouth: 0.9, mouthOpen: 0.28, mouthWidth: 0.75, brow: 0.25, blush: 0.5 }),
  laugh: face({ arcs: 1, mouth: 1, mouthOpen: 0.95, mouthWidth: 0.85, teeth: 1, brow: 0.4, blush: 0.6 }),
  sad: face({ mouth: -0.75, mouthWidth: 0.45, browTilt: -0.85, brow: 0.1, eyeOpen: 0.72, pupil: 1.1 }),
  cry: face({ mouth: -0.9, mouthOpen: 0.5, mouthWidth: 0.6, browTilt: -1, eyeOpen: 0.5, tears: 1 }),
  angry: face({ mouth: -0.5, mouthWidth: 0.55, browTilt: 1, brow: -0.55, eyeOpen: 0.7, pupil: 0.85 }),
  shout: face({ mouth: -0.35, mouthOpen: 1, mouthWidth: 0.75, teeth: 1, browTilt: 1, brow: -0.4, pupil: 0.8 }),
  shock: face({ eye: 1.3, pupil: 0.5, brow: 1, mouth: 0, mouthOpen: 0.85, mouthWidth: 0.34 }),
  scared: face({ eye: 1.2, pupil: 0.55, brow: 0.7, browTilt: -0.8, mouth: -0.55, mouthOpen: 0.3, mouthWidth: 0.7, teeth: 1, sweat: 1 }),
  smug: face({ eyeOpen: 0.52, mouth: 0.75, mouthWidth: 0.5, browSkew: 0.9, brow: 0.1 }),
  confused: face({ browSkew: 1, brow: 0.2, mouth: -0.25, mouthWidth: 0.36, pupil: 0.9 }),
  sleepy: face({ eyeOpen: 0.28, mouth: -0.1, mouthWidth: 0.34, brow: -0.1, browTilt: -0.3 }),
  asleep: face({ eyeOpen: 0, mouth: 0.1, mouthOpen: 0.3, mouthWidth: 0.22 }),
  determined: face({ browTilt: 0.7, brow: -0.35, mouth: 0.25, mouthWidth: 0.5 }),
  worried: face({ browTilt: -0.7, brow: 0.35, mouth: -0.35, mouthWidth: 0.45, sweat: 0.7 }),
  love: face({ hearts: 1, mouth: 1, mouthOpen: 0.45, mouthWidth: 0.7, brow: 0.5, blush: 1 }),
  out: face({ out: 1, mouth: -0.3, mouthOpen: 0.35, mouthWidth: 0.4 }),
} satisfies Record<string, Face>;
export type Expression = keyof typeof EXPRESSIONS;

/** Degrees. `out` away from the body, `swing` forwards, `bend` at the elbow or knee. */
export type Limb = { out: number; swing: number; bend: number; /** 0..1 an arm that goes up on its own side from every angle (a cheer), instead of forwards. */ up?: number; /** 0..1 it swings in depth, as a runner's does, and is seen from where the body is turned. */ deep?: number };
/** A hand that goes to the face. */
export type Reach = {
  /** 0 no .. 1 there. */
  on: number;
  /** 0 chin .. 1 eyes. */
  up: number;
  /** Towards the hand's own side. */
  out: number;
  /** 0..1 the arm nearer to the camera does it, whichever it is. */
  near?: number;
};
export type Pose = {
  /** Degrees, forwards. */
  lean: number;
  /** Head heights off the ground. */
  bob: number;
  /** 0 normal, positive squashes, negative stretches. */
  squash: number;
  /** Degrees. */
  headTilt: number;
  /** Head heights down into the shoulders. */
  headDrop: number;
  armL: Limb;
  armR: Limb;
  legL: Limb;
  legR: Limb;
  /** 0 standing .. 1 sitting. */
  sit: number;
  /** 0..1: hands brought in front of the body (seen from the front). */
  inL: number;
  inR: number;
  reachL: Reach;
  reachR: Reach;
};

const limb = (out = 0, swing = 0, bend = 0, up = 0): Limb => ({ out, swing, bend, up });
const STAND: Pose = {
  lean: 0, bob: 0, squash: 0, headTilt: 0, headDrop: 0,
  armL: limb(16, 0, 10), armR: limb(16, 0, 10), legL: limb(5), legR: limb(5), sit: 0, inL: 0, inR: 0,
  reachL: { on: 0, up: 0, out: 0 }, reachR: { on: 0, up: 0, out: 0 },
};
const pose = (p: Partial<Pose>): Pose => ({ ...STAND, ...p });

/** The right arm is the one nearer screen right when it looks at the camera. */
export const POSES = {
  stand: pose({}),
  point: pose({ armR: limb(80, 74, 2), lean: 3 }),
  pointUp: pose({ armR: limb(142, 150, 14, 1), headTilt: -4 }),
  cheer: pose({ armL: limb(146, 150, 14, 1), armR: limb(146, 150, 14, 1), squash: -0.04, headTilt: -3 }),
  shrug: pose({ armL: limb(34, 18, 62), armR: limb(34, 18, 62), headTilt: 8, headDrop: -0.03 }),
  think: pose({ armR: limb(30, 48, 110), reachR: { on: 1, up: 0, out: 14 }, armL: limb(20, 34, 74), inL: 0.8, headTilt: 8 }),
  hips: pose({ armL: limb(32, 0, 0), inL: 0.14, armR: limb(32, 0, 0), inR: 0.14 }),
  crossed: pose({ armL: limb(22, 34, 78), armR: limb(22, 34, 78), inL: 1, inR: 1 }),
  carry: pose({ armL: limb(22, 34, 56), armR: limb(22, 34, 56), inL: 0.4, inR: 0.4, lean: -4 }),
  wave: pose({ armR: limb(120, 120, 42, 1) }),
  facepalm: pose({ armR: limb(44, 60, 120), reachR: { on: 1, up: 0.88, out: 40, near: 1 }, headDrop: 0.13, headTilt: 7, lean: 5 }),
  hide: pose({ armL: limb(60, 60, 110), armR: limb(60, 60, 110), reachL: { on: 1, up: 0.36, out: 36 }, reachR: { on: 1, up: 0.36, out: 36 }, headDrop: 0.08, squash: 0.07, lean: 4 }),
  sit: pose({ sit: 1, legL: limb(10, 82, -78), legR: limb(10, 82, -78), armL: limb(14, 26, 22), armR: limb(14, 26, 22) }),
  crouch: pose({ squash: 0.16, legL: limb(22, 24, -44), legR: limb(22, 24, -44), lean: 14 }),
  jump: pose({ bob: 0.35, armL: limb(118, 110, 20, 1), armR: limb(118, 110, 20, 1), legL: limb(20, -18, -52), legR: limb(14, 40, -62), squash: -0.06 }),
  fall: pose({ bob: 0.2, armL: limb(132, -120, 24, 1), armR: limb(112, 110, 30, 1), legL: limb(34, -30, -30), legR: limb(38, 30, -40), headTilt: -10, lean: -12 }),
} satisfies Record<string, Pose>;
export type PoseName = keyof typeof POSES | "walk" | "run";

export const mixLimb = (a: Limb, b: Limb, t: number): Limb => ({ out: lerp(a.out, b.out, t), swing: lerp(a.swing, b.swing, t), bend: lerp(a.bend, b.bend, t), up: lerp(a.up ?? 0, b.up ?? 0, t), deep: lerp(a.deep ?? 0, b.deep ?? 0, t) });

export const mixReach = (a: Reach, b: Reach, t: number): Reach => ({
  on: lerp(a.on, b.on, t),
  near: lerp(a.near ?? 0, b.near ?? 0, t),
  // A hand on its way to the face already goes to its own spot.
  up: a.on > 0 && b.on > 0 ? lerp(a.up, b.up, t) : a.on > 0 ? a.up : b.up,
  out: a.on > 0 && b.on > 0 ? lerp(a.out, b.out, t) : a.on > 0 ? a.out : b.out,
});

/** `t` may pass 1 a little: an arm that overshoots and comes back. */
export function mixPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t === 1) return b;
  const k = Math.min(1, t);
  return {
    lean: lerp(a.lean, b.lean, t), bob: lerp(a.bob, b.bob, k), squash: lerp(a.squash, b.squash, t),
    headTilt: lerp(a.headTilt, b.headTilt, t), headDrop: lerp(a.headDrop, b.headDrop, k), sit: lerp(a.sit, b.sit, k),
    inL: lerp(a.inL, b.inL, k), inR: lerp(a.inR, b.inR, k), reachL: mixReach(a.reachL, b.reachL, k), reachR: mixReach(a.reachR, b.reachR, k),
    armL: mixLimb(a.armL, b.armL, t), armR: mixLimb(a.armR, b.armR, t), legL: mixLimb(a.legL, b.legL, k), legR: mixLimb(a.legR, b.legR, k),
  };
}

export function mixFace(a: Face, b: Face, t: number): Face {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {} as Face;
  for (const k of Object.keys(a) as (keyof Face)[]) out[k] = lerp(a[k], b[k], t);
  return out;
}

/** One step cycle (phase 0..1 = two steps). `energy` 1 walks, 1.7 runs. */
export function walkPose(phase: number, energy = 1): Pose {
  const a = phase * Math.PI * 2;
  const s = Math.sin(a);
  const reach = 27 * Math.min(energy, 1.5);
  // A leg is in the air while it swings forwards (its sine is growing).
  // A run's arms swing less and stay bent: at 11 frames a cycle a wide swing is gone in one of them.
  const deep = clamp((energy - 1) / 0.5);
  const arm = (v: number): Limb => ({ ...limb(lerp(13, 20, deep), v * lerp(34, 44, deep), lerp(16 + 60 * (energy - 1), 66 + 6 * v, deep)), deep });
  const lift = (p: number) => Math.max(0, Math.cos(p)) ** 1.3 * 46 * Math.min(energy, 1.7);
  return {
    ...STAND,
    lean: 3 + 9 * (energy - 1) + 1.6 * Math.cos(2 * a),
    bob: 0.05 * energy * Math.abs(Math.cos(a)),
    squash: 0.016 * energy * Math.cos(2 * a + Math.PI),
    headTilt: 2.2 * Math.sin(a + 0.6),
    armL: arm(s * lerp(energy, 1, deep)),
    armR: arm(-s * lerp(energy, 1, deep)),
    legL: limb(3, -s * reach, -lift(a + Math.PI)),
    legR: limb(3, s * reach, -lift(a)),
  };
}

/** Slow breathing so nobody stands like a photo. */
export function breathe(p: Pose, frame: number, seed: number): Pose {
  const a = (frame / 62 + seed * 0.37) * Math.PI * 2;
  const s = Math.sin(a);
  return {
    ...p,
    squash: p.squash + 0.009 * s,
    headTilt: p.headTilt + 0.9 * Math.sin(a * 0.5 + seed),
    armL: { ...p.armL, out: p.armL.out + 1.4 * s },
    armR: { ...p.armR, out: p.armR.out + 1.4 * s },
  };
}

/** How open the eyes are: a blink of 4 frames every 1-3 s, on its own rhythm per character. */
export function blinkAt(frame: number, seed: number): number {
  let t = Math.floor(8 + rnd("blink-start", seed) * 50);
  for (let i = 0; i < 4000 && t <= frame; i++) {
    const n = frame - t;
    if (n < 4) return [0.45, 0, 0, 0.5][Math.floor(n)];
    t += 4 + Math.floor(26 + rnd("blink", seed, i) * 62);
  }
  return 1;
}

/** A talking mouth for when there is no voice to follow: syllables of three frames. */
export function babbleAt(frame: number, seed: number): number {
  const step = 3;
  const i = Math.floor(frame / step);
  const at = (n: number) => (rnd("rest", seed, Math.floor(n / 7)) < 0.12 ? 0.04 : 0.12 + 0.78 * rnd("babble", seed, n));
  return lerp(at(i), at(i + 1), smoother((frame % step) / step));
}
