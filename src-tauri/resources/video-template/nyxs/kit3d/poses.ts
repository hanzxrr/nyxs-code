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
export type Limb = { out: number; swing: number; bend: number; /** 0..1 an arm that goes up on its own side from every angle (a cheer), instead of forwards. */ up?: number; /** 0..1 it swings in depth, as a runner's does, and is seen from where the body is turned. */ deep?: number; /** Degrees the forearm rolls around the upper arm, so the elbow can point forwards, backwards or out. */ twist?: number; /** Degrees the hand turns around the forearm. */ wrist?: number; /** Relaxed without it, and open when the arm is up. */ hand?: Hand; /** Of a leg. */ foot?: Foot };
/** Where a foot goes, for a step. */
export type Foot = {
  /** Units ahead of the hip. */
  x: number;
  /** Units the ankle is over where it stands. */
  y: number;
  /** Degrees, toes down. */
  tilt: number;
  /** 0 the leg follows its own angles .. 1 it gets there. */
  on: number;
};
/** What the fingers do, 0..1 each: numbers, so a hand opens and closes little by little. */
export type Hand = {
  /** 0 straight fingers .. 1 a fist. */
  curl: number;
  /** 0 together .. 1 apart. */
  spread: number;
  /** 0 the first finger like the others .. 1 straight while they close. */
  index: number;
};
const RELAXED: Hand = { curl: 0.3, spread: 0.12, index: 0 };
const OPEN: Hand = { curl: 0, spread: 1, index: 0 };
const FIST: Hand = { curl: 1, spread: 0, index: 0 };
const POINTING: Hand = { curl: 1, spread: 0, index: 1 };
/** An arm that doesn't say what its hand does lets it hang, and opens it when it goes up. */
export const handOf = (l: Limb): Hand => l.hand ?? mixHand(RELAXED, OPEN, clamp((l.up ?? 0) * 1.4));
export const mixHand = (a: Hand, b: Hand, t: number): Hand => ({ curl: lerp(a.curl, b.curl, t), spread: lerp(a.spread, b.spread, t), index: lerp(a.index, b.index, t) });
/** A hand that goes to the face. */
/**
 * A foot set down somewhere off the ground while standing (a step, a plank, a stool, a ball to kick from), instead of
 * hanging from `legL`/`legR`. Metres from where the foot stands: `up`, `forward` (+ the way the body faces) and
 * `out` (away from the other foot). The other foot stays planted and the body goes over it.
 */
export type Plant = { up: number; forward?: number; out?: number; /** 0..1, to ease it in; default 1. */ on?: number };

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
  /** Units the body goes over its left (the picture's right, from the front) while the feet stay. */
  sway?: number;
  /** 0 standing .. 1 sitting. */
  sit: number;
  /** 0..1: hands brought in front of the body (seen from the front). */
  inL: number;
  inR: number;
  reachL: Reach;
  reachR: Reach;
  /** A foot set down on something (see `Plant`). */
  plantL?: Plant;
  plantR?: Plant;
  /**
   * 0 standing .. 1 down on the heels: the 3D figure's hips go down and its knees forward with the feet kept on the
   * floor. Before, `crouch` only bent the knees a little and the figure still read as standing (short 15, 2026-12-10).
   */
  squat?: number;
};

const limb = (out = 0, swing = 0, bend = 0, up = 0, hand?: Hand, twist = 0, wrist = 0): Limb => ({ out, swing, bend, up, twist, wrist, ...(hand ? { hand } : {}) });
const STAND: Pose = {
  lean: 0, bob: 0, squash: 0, headTilt: 0, headDrop: 0,
  armL: limb(16, 0, 10), armR: limb(16, 0, 10), legL: limb(5), legR: limb(5), sit: 0, inL: 0, inR: 0,
  reachL: { on: 0, up: 0, out: 0 }, reachR: { on: 0, up: 0, out: 0 },
};
const pose = (p: Partial<Pose>): Pose => ({ ...STAND, ...p });

/** The right arm is the one nearer screen right when it looks at the camera. */
export const POSES = {
  stand: pose({}),
  point: pose({ armR: limb(80, 74, 2, 0, POINTING), lean: 3 }),
  pointUp: pose({ armR: limb(142, 150, 14, 1, POINTING), headTilt: -4 }),
  cheer: pose({ armL: limb(146, 150, 14, 1), armR: limb(146, 150, 14, 1), squash: -0.04, headTilt: -3 }),
  shrug: pose({ armL: limb(34, 18, 62, 0, OPEN), armR: limb(34, 18, 62, 0, OPEN), headTilt: 8, headDrop: -0.03 }),
  think: pose({ armR: limb(26, 40, 112, 0, { curl: 0.9, spread: 0, index: 0.6 }), reachR: { on: 1, up: 0, out: 8 }, armL: limb(22, 28, 78), inL: 0.5, headTilt: 8 }),
  // Fists on the hips, elbows out and a little back; the roll brings each forearm in to the waist (with no bend
  // and no roll the arms only hung by the sides).
  hips: pose({ armL: limb(58, -25, 85, 0, FIST, -35), inL: 0.3, armR: limb(58, -25, 85, 0, FIST, 35), inR: 0.3 }),
  // Folded on the chest: the forearms lie level, the left one over the right, each fist by the other elbow. The
  // roll (`twist`) turns each forearm inwards; brought in with `inL`/`inR` alone they rose to the shoulders in an X.
  crossed: pose({ armL: limb(30, 45, 57, 0, FIST, -45), armR: limb(30, 41, 41, 0, FIST, 45), inL: 0.35, inR: 0.35 }),
  carry: pose({ armL: limb(22, 34, 56), armR: limb(22, 34, 56), inL: 0.4, inR: 0.4, lean: -4 }),
  wave: pose({ armR: limb(120, 120, 42, 1) }),
  facepalm: pose({ armR: { ...limb(44, 60, 120), hand: { curl: 0, spread: 0.3, index: 0 } }, reachR: { on: 1, up: 0.84, out: 44, near: 1 }, headDrop: 0.13, headTilt: 7, lean: 5 }),
  hide: pose({ armL: limb(55, 55, 115), armR: limb(55, 55, 115), reachL: { on: 1, up: 0.55, out: 30 }, reachR: { on: 1, up: 0.55, out: 30 }, headDrop: 0.08, squash: 0.07, lean: 4 }),
  sit: pose({ sit: 1, legL: limb(10, 82, -78), legR: limb(10, 82, -78), armL: limb(14, 26, 22), armR: limb(14, 26, 22) }),
  crouch: pose({ squat: 0.85, squash: 0.04, legL: limb(22, 24, -44), legR: limb(22, 24, -44), lean: 24, headTilt: -6, armL: limb(20, 48, 40), armR: limb(20, 48, 40) }),
  jump: pose({ bob: 0.35, armL: limb(118, 110, 20, 1), armR: limb(118, 110, 20, 1), legL: limb(20, -18, -52), legR: limb(14, 40, -62), squash: -0.06 }),
  fall: pose({ bob: 0.2, armL: limb(132, -120, 24, 1, OPEN), armR: limb(112, 110, 30, 1), legL: limb(34, -30, -30), legR: limb(38, 30, -40), headTilt: -10, lean: -12 }),
  // Four arms that play with every angle: forward, back, across and high, each with its own roll and wrist.
  armForward: pose({ armR: limb(12, 86, 10, 0, OPEN, 0), lean: 2 }),
  armBack: pose({ armR: limb(14, -68, 12, 0, RELAXED, 0) }),
  armAcross: pose({ armR: limb(2, 58, 24, 0, OPEN, 55), lean: 2 }),
  armHigh: pose({ armR: limb(122, 18, 16, 1, OPEN, 0), headTilt: -4 }),
  armElbowUp: pose({ armR: limb(72, 12, 108, 0, FIST, 70) }),
  armWrist: pose({ armR: limb(34, 18, 62, 0, OPEN, 0, 80) }),
} satisfies Record<string, Pose>;
export type PoseName = keyof typeof POSES | "walk" | "run";

export const mixLimb = (a: Limb, b: Limb, t: number): Limb => ({ out: lerp(a.out, b.out, t), swing: lerp(a.swing, b.swing, t), bend: lerp(a.bend, b.bend, t), up: lerp(a.up ?? 0, b.up ?? 0, t), deep: lerp(a.deep ?? 0, b.deep ?? 0, t), twist: lerp(a.twist ?? 0, b.twist ?? 0, t), wrist: lerp(a.wrist ?? 0, b.wrist ?? 0, t), hand: mixHand(handOf(a), handOf(b), t), ...(a.foot || b.foot ? { foot: mixFoot(a.foot, b.foot, t) } : {}) });

/** A leg with no step fades into one that has it. */
function mixFoot(a: Foot | undefined, b: Foot | undefined, t: number): Foot {
  const from = a ?? { ...b!, on: 0 };
  const to = b ?? { ...a!, on: 0 };
  return { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), tilt: lerp(from.tilt, to.tilt, t), on: lerp(from.on, to.on, t) };
}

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
    headTilt: lerp(a.headTilt, b.headTilt, t), headDrop: lerp(a.headDrop, b.headDrop, k), sway: lerp(a.sway ?? 0, b.sway ?? 0, k), sit: lerp(a.sit, b.sit, k),
    inL: lerp(a.inL, b.inL, k), inR: lerp(a.inR, b.inR, k), reachL: mixReach(a.reachL, b.reachL, k), reachR: mixReach(a.reachR, b.reachR, k),
    armL: mixLimb(a.armL, b.armL, t), armR: mixLimb(a.armR, b.armR, t), legL: mixLimb(a.legL, b.legL, k), legR: mixLimb(a.legR, b.legR, k),
    plantL: mixPlant(a.plantL, b.plantL, k), plantR: mixPlant(a.plantR, b.plantR, k),
    ...(a.squat || b.squat ? { squat: lerp(a.squat ?? 0, b.squat ?? 0, k) } : {}),
  };
}

/** A planted foot eases in and out where it is set, not from the ground under the other foot. */
function mixPlant(a: Plant | undefined, b: Plant | undefined, t: number): Plant | undefined {
  if (!a && !b) return undefined;
  const from = a ?? { ...b!, on: 0 };
  const to = b ?? { ...a!, on: 0 };
  return { up: lerp(from.up, to.up, t), forward: lerp(from.forward ?? 0, to.forward ?? 0, t), out: lerp(from.out ?? 0, to.out ?? 0, t), on: lerp(from.on ?? 1, to.on ?? 1, t) };
}

export function mixFace(a: Face, b: Face, t: number): Face {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {} as Face;
  for (const k of Object.keys(a) as (keyof Face)[]) out[k] = lerp(a[k], b[k], t);
  return out;
}

/** How a walk of some energy steps: 1 walks, 1.7 runs, under 1 strolls. */
function gaitOf(energy: number) {
  const run = clamp((energy - 1.1) / 0.6);
  return {
    run,
    /** Units of the drawing a foot goes ahead of the hip, and as much behind. */
    half: lerp(lerp(64, 96, clamp((energy - 0.75) / 0.35)), 116, run),
    /** Share of the cycle a foot is on the ground. Under a half, there are moments in the air. */
    ground: lerp(0.6, 0.38, run),
  };
}

/** Heights of the character that a cycle of two steps takes it: as far as a foot goes back while it's on the ground, so it never slides. */
export function strideOf(energy: number): number {
  const { half, ground } = gaitOf(energy);
  return (2 * half) / ground / 900;
}

/** Where a foot is at `u` of its own cycle: it lands on its heel, rolls, leaves from its toes and swings ahead. */
function footAt(u: number, energy: number): Foot {
  const { half, ground, run } = gaitOf(energy);
  if (u < ground) {
    const v = u / ground;
    const heel = 1 - smoother(clamp(v / 0.22));
    const toes = smoother(clamp((v - 0.58) / 0.42));
    const tilt = -18 * heel * (1 - run * 0.6) + lerp(30, 40, run) * toes;
    // It turns on its toes, so the ankle comes up.
    return { x: half * (1 - 2 * v), y: Math.sin((Math.max(0, tilt) * Math.PI) / 180) * 46, tilt, on: 1 };
  }
  const v = (u - ground) / (1 - ground);
  const from = lerp(30, 40, run);
  const back = Math.sin(Math.PI * Math.min(1, v * 1.5));
  return {
    x: lerp(-half, half, smoother(v)),
    y: lerp(Math.sin((from * Math.PI) / 180) * 46, 0, smoother(v)) + Math.sin(Math.PI * v) ** 1.2 * lerp(16, 62, run),
    tilt: lerp(from, -18 * (1 - run * 0.6), smoother(clamp(v * 1.15))) + lerp(8, 26, run) * Math.max(0, back) * (1 - v),
    on: 1,
  };
}

/** One step cycle (phase 0..1 = two steps). `energy` 1 walks, 1.7 runs. */
export function walkPose(phase: number, energy = 1): Pose {
  const a = phase * Math.PI * 2;
  const { run, half } = gaitOf(energy);
  const wrap = (u: number) => ((u % 1) + 1) % 1;
  const right = footAt(wrap(phase), energy);
  const left = footAt(wrap(phase + 0.5), energy);
  // Arms go against the legs and arrive a little after them; the head, a little after the body.
  const s = Math.cos(a - 0.35);
  const deep = lerp(0.5, 1, run);
  const hand = mixHand(RELAXED, { curl: 0.92, spread: 0, index: 0 }, run);
  const arm = (v: number): Limb => ({
    hand,
    ...limb(lerp(13, 20, run), v * lerp(27 * Math.min(1, energy), 44, run), lerp(14 + 12 * Math.max(0, v), 66 + 6 * v, run)),
    deep,
  });
  // A leg at its full length only reaches so far: the hip comes down when both feet are apart.
  const drop = (210 - Math.sqrt(222 * 222 - half * half)) / 300;
  const apart = (1 + Math.cos(2 * a)) / 2;
  const bob = lerp(-drop * apart + 0.006 * (1 - apart), 0.052 * Math.cos(2 * (a - 2 * Math.PI * 0.44)) - 0.01, run);
  const angle = (x: number) => (Math.atan2(x, 210) * 180) / Math.PI;
  const leg = (foot: Foot): Limb => ({ ...limb(3, angle(foot.x), -foot.y * 0.5), foot });
  return {
    ...STAND,
    lean: lerp(2, 10, run) + 1.2 * Math.cos(2 * a - 0.6),
    bob,
    squash: lerp(0.012, 0.022, run) * Math.cos(2 * a - 0.5),
    headTilt: 2 * Math.sin(a - 0.5),
    headDrop: 0.008 * Math.cos(2 * a - 1.1),
    // The weight goes over the foot that is on the ground.
    sway: Math.sin(a) * lerp(9, 5, run),
    armL: arm(s),
    armR: arm(-s),
    legL: leg(left),
    legR: leg(right),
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

/** An expression from a frame on. */
export type ExpressionKey = { at: number; expression: Expression | Partial<Face> };
/** A pose from a frame on. */
export type PoseKey = { at: number; pose: PoseName | Partial<Pose>; /** Frames to reach it (default 8). */ over?: number };
