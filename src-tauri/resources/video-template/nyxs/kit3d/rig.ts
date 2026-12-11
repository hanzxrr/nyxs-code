// Where a character's joints are on its canvas: plain numbers, so every pose can be checked at every
// angle without drawing it. The front and side views are two readings of the same pose, mixed by how
// far it has turned; nothing switches at a given angle, so turning never jumps.
import { clamp, lerp, smoother } from "./math";
import { handOf, mixLimb, mixReach, type Limb, type Pose, type Reach, type Hand } from "./poses";

/** Design units of the canvas: soles near y = 1040, centre x = 380. */
export const CARD_W = 760;
export const CARD_H = 1120;
export const CX = CARD_W / 2;
export const FLOOR = 1040;
/** The two bones of an arm, and from the wrist to the middle of the hand. */
export const BONE = 102;
export const PALM = 30;
/** Radius that holds a closed hand, outline included. */
export const HAND_R = 36;
/** Design units from the floor to the underside of a sitting figure (hip at 930, thigh 28 thick). Short
 *  legs: a real chair is higher, so whoever sits on one is lifted onto it (`Figure`'s `seat`). */
export const SIT_UNDER = FLOOR - (800 + 130 - 10 + 28);
/**
 * Of the 3D `Figure` (900 units tall): units from the floor to under its thighs when it sits with nothing under it.
 * A seat higher than that (in metres, times the height over 900) lifts it by the difference. 238 puts a 1.7 m
 * figure on a kitchen chair (0.45 m) as it was drawn before seats had heights of their own.
 */
export const FIGURE_SEAT = 238;
/** Design units the feet may hang under the floor and still be on the canvas, boot included. */
export const HANG_MAX = CARD_H - FLOOR - 32;

export type P = { x: number; y: number };
export type RigDesign = { outfit: string; hair: string; hat: string; wide: number; headSize: number; beard?: string };

/** Something the hand goes to: where, how much (0..1), and whether it is in front of the face. */
export type HandGoal = { target: P; weight: number; over: boolean; /** 0..1 the elbow goes out to its side, where it's seen past what the hands hold. */ out?: number };

export type Arm = {
  /** What its fingers do. */
  hand: Hand;
  /** Where its thumb is across the hand, -1..1: never a jump, it slides over as the hand turns. */
  thumb: number;
  k: -1 | 1;
  shoulder: P;
  elbow: P;
  wrist: P;
  /** Middle of the hand: what a held thing is held by. */
  grip: P;
  /** Direction of the forearm, in radians. */
  angle: number;
  /** 0..1 how much of the arm is in front of the chest; the rest is behind it. */
  front: number;
  /** 0..1 its upper half is behind the chest, and only its forearm in front. */
  behind: number;
  /** In front of the face: only for a pose (or a held thing) that goes there. */
  over: boolean;
  /** 0..1 darker, as the far arm is. */
  dim: number;
  /** 0..1 up on its own side. */
  raised: number;
};

export type Rig = {
  side: -1 | 1;
  /** `side` without the jump at the front: 1 at 0 and to the right, down to -1 on the way to the left. */
  lean: number;
  prof: number;
  turn: number;
  H: number;
  W: number;
  tw: number;
  bodyH: number;
  hipY: number;
  ty: number;
  by: number;
  /** Half the width of the torso at the shoulders. */
  shoulderHalf: number;
  neck: P;
  /** Radians. */
  headTilt: number;
  armL: Arm;
  armR: Arm;
  /** From points of the head (origin at the neck, up negative) to the canvas. */
  onHead: (p: P) => P;
  face: { mouth: P; chin: P; eyeL: P; eyeR: P; brow: P };
};

const rad = (d: number) => (d * Math.PI) / 180;
const ramp = (v: number, from: number, to: number) => smoother(clamp((v - from) / (to - from)));
const mixP = (a: P, b: P, t: number): P => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

/** A direction halfway between its front and side readings. When they are opposite it goes round by below, never through nothing. */
function bone(frontDeg: number, sideDeg: number, k: number, side: number, w: number): P {
  const v = {
    x: lerp(Math.sin(rad(frontDeg)) * k, Math.sin(rad(sideDeg)) * side, w),
    y: lerp(Math.cos(rad(frontDeg)), Math.cos(rad(sideDeg)), w),
  };
  v.y += 1.1 * Math.max(0, 1 - Math.hypot(v.x, v.y));
  const l = Math.hypot(v.x, v.y);
  // Its whole length even in between: a limb that shrinks as it turns looks broken.
  const want = Math.min(1, l * 2.4);
  return l < 1e-6 ? v : { x: (v.x / l) * want, y: (v.y / l) * want };
}

/** Elbow for a hand at `to` with bones of fixed length; the hand comes closer when it can't reach. */
function bend(from: P, to: P, l1: number, l2: number, pref: P): { elbow: P; hand: P } {
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  let d = Math.hypot(dx, dy) || 1e-6;
  const far = l1 + l2 - 0.5;
  const near = Math.abs(l1 - l2) + 0.5;
  const reach = clamp(d, near, far);
  dx /= d;
  dy /= d;
  d = reach;
  const hand = { x: from.x + dx * d, y: from.y + dy * d };
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  // Which way it bends. Around the tie it goes through straight instead of flipping.
  const s = clamp((-dy * pref.x + dx * pref.y) / (0.3 * (Math.hypot(pref.x, pref.y) || 1)), -1, 1);
  return { elbow: { x: from.x + dx * along - dy * up * s, y: from.y + dy * along + dx * up * s }, hand };
}

/** How far over its skull the hair or the hat sticks out to the sides. */
function headWidth(d: RigDesign) {
  if (d.hat === "straw") return 1.3;
  if (d.hat === "topHat" || d.hat === "helmet") return 1.16;
  if (d.hair === "curly" || d.hair === "long" || d.hair === "bob") return 1.16;
  return 1.04;
}

export function rigOf(
  d: RigDesign, p: Pose, turned: number, back = false, goals?: { L?: (r: Rig) => HandGoal | null; R?: (r: Rig) => HandGoal | null },
): Rig {
  const turn = back ? 0 : clamp(turned, -1, 1);
  const side = turn < 0 ? -1 : 1;
  const prof = Math.abs(turn);
  const H = 300 * d.headSize;
  const W = 296 * d.headSize;
  const bodyH = 300 * (1 - p.squash * 0.8);
  const hipY = 800 + p.sit * 130 - p.bob * H + p.squash * 120;
  const tw = 176 * d.wide * (1 + p.squash * 0.7) * (1 - prof * 0.08);
  const long = d.outfit === "coat" || d.outfit === "dress" || d.outfit === "robe";
  const ty = hipY - bodyH + 24;
  const neck: P = { x: CX + turn * tw * 0.14, y: ty + 16 + p.headDrop * H };
  const lean = turn >= 0 ? 1 : lerp(1, -1, ramp(-turn, 0, 0.3));
  const headTilt = rad(p.headTilt * lean);
  const onHead = (q: P): P => ({
    x: neck.x + q.x * Math.cos(headTilt) - q.y * Math.sin(headTilt),
    y: neck.y + q.x * Math.sin(headTilt) + q.y * Math.cos(headTilt),
  });
  const gap = W * 0.205 * (1 - prof * 0.3);
  const shift = turn * W * 0.15 * 1.12;
  const mouthX = shift + turn * W * 0.05;
  const shoulderHalf = tw * (d.outfit === "dress" ? 0.7 : 0.86) * 0.5;
  const rig: Rig = {
    // A long coat stops on the lap of someone sitting: down to the floor it read as kneeling.
    side, lean, prof, turn, H, W, tw, bodyH, hipY, ty, by: hipY + (long ? lerp(118, 46, clamp(p.sit)) : 26), shoulderHalf, neck, headTilt, onHead,
    face: {
      mouth: onHead({ x: mouthX, y: -H * 0.135 }),
      chin: onHead({ x: mouthX, y: 24 }),
      eyeL: onHead({ x: shift - gap, y: -H * 0.47 }),
      eyeR: onHead({ x: shift + gap, y: -H * 0.47 }),
      brow: onHead({ x: shift, y: -H * 0.6 }),
    },
    armL: null as unknown as Arm,
    armR: null as unknown as Arm,
  };
  // A gesture for the arm nearer to the camera changes hands as the character turns past the front.
  const swap = turn > 0 ? ramp(turn, 0.02, 0.12) * (p.reachR.near ?? 0) : ramp(-turn, 0.02, 0.12) * (p.reachL.near ?? 0);
  const L = { limb: mixLimb(p.armL, p.armR, swap), in: lerp(p.inL, p.inR, swap), reach: mixReach(p.reachL, p.reachR, swap) };
  const R = { limb: mixLimb(p.armR, p.armL, swap), in: lerp(p.inR, p.inL, swap), reach: mixReach(p.reachR, p.reachL, swap) };
  rig.armL = arm(rig, d, -1, L.limb, L.in, L.reach, back, goals?.L?.(rig) ?? null);
  rig.armR = arm(rig, d, 1, R.limb, R.in, R.reach, back, goals?.R?.(rig) ?? null);
  return rig;
}

function arm(r: Rig, d: RigDesign, k: -1 | 1, l: Limb, inward: number, reach: Reach, back: boolean, goal: HandGoal | null): Arm {
  const { side, prof, tw } = r;
  // Facing right, the arm on the right of the picture is the far one: the body turns and takes it behind.
  const far = k === side;
  // The near arm takes its side reading early; the far one shows on its own edge for longer.
  const busy = smoother(clamp(Math.max(inward * 6, reach.on * 2, goal ? goal.weight * 2 : 0)));
  const w = lerp(far ? ramp(prof, 0.2, 0.9) : 0, ramp(prof, 0.1, 0.34), far ? busy : 1);
  const theta = rad(prof * 72);

  // On the edge of the chest from the front, near its middle from the side; always on the cloth, and as
  // high as the chin: any lower, a side view shows its end on the chest.
  const half = Math.min(tw * 0.42, r.shoulderHalf - 5);
  const shoulder: P = { x: CX + k * half * Math.cos(theta) + r.turn * 4, y: Math.max(r.hipY - r.bodyH + 58, r.neck.y + 6) };
  // A raised arm goes up on its own side from every angle, clear of the face; a lower one goes forwards.
  const raised = ramp(l.up ?? 0, 0, 0.36);
  // Up, its end would show under the chin.
  shoulder.y = lerp(shoulder.y, Math.min(shoulder.y, r.neck.y - 12), raised);
  const wu = w * (1 - 0.94 * raised);
  // The far arm hangs a little ahead, or the body would hide it.
  const ahead0 = far ? 17 * w * (1 - raised) * Math.max(0, 1 - Math.abs(l.swing) / 34) * (1 - ramp(inward, 0, 0.2)) : 0;
  const swing = l.swing + ahead0;
  const a = bone(l.out, swing, k, side, wu);
  const b = bone(l.out + l.bend * (1 - Math.min(1, inward * 3) * 1.2), swing + l.bend, k, side, wu);
  const upper = Math.hypot(a.x, a.y) * BONE;
  let elbow: P = { x: shoulder.x + a.x * BONE, y: shoulder.y + a.y * BONE };
  let grip: P = { x: elbow.x + b.x * (BONE + PALM), y: elbow.y + b.y * (BONE + PALM) };
  const lower = Math.hypot(b.x, b.y) * (BONE + PALM);
  if (l.deep) {
    const d3 = inDepth(shoulder, l, k, r.turn);
    elbow = mixP(elbow, d3.elbow, l.deep);
    grip = mixP(grip, d3.grip, l.deep);
  }

  // Hands that rest on the body, on the face or on something held: the arm gets there with its own bones.
  const rest = restOf(r, k, l, inward, shoulder.y, theta);
  const ahead = ramp(l.swing + l.bend * 0.5, 4, 40);
  const aim = Math.max(clamp(reach.on), goal ? clamp(goal.weight) : 0);
  const inW = smoother(clamp(inward * 8)) * (1 - w * ahead * (1 - ramp(inward, 0.5, 0.75)));
  let target = around(shoulder, grip, rest, inW);
  let hold = inW;
  if (reach.on > 0) {
    const at = faceSpot(r, k, reach);
    target = mixP(target, at, smoother(clamp(reach.on)));
    hold = Math.max(hold, smoother(clamp(reach.on)));
  }
  if (goal && goal.weight > 0) {
    target = mixP(target, goal.target, smoother(clamp(goal.weight)));
    hold = Math.max(hold, smoother(clamp(goal.weight)));
  }
  if (hold > 0) {
    const l1 = lerp(upper, BONE, hold);
    const l2 = lerp(lower, BONE + PALM, hold);
    const px = -(grip.y - shoulder.y);
    const py = grip.x - shoulder.x;
    const pl = Math.hypot(px, py) || 1;
    // How bent its own elbow is, and to which side: none for a straight arm.
    const own = clamp((px * (elbow.x - shoulder.x) + py * (elbow.y - shoulder.y)) / pl / 30, -1, 1);
    // Elbows go out and down from the front, back and down from the side.
    const open = clamp((l.out - 18) / 12);
    const late = far ? lerp(w, ramp(prof, 0.62, 1), open * (1 - aim)) : w;
    const want: P = { x: lerp(k * lerp(0.5, 1.2, open), lerp(far ? -side * (0.5 - 0.5 * open) : -side * 0.9, side * 0.5, aim), late), y: 0.75 };
    const pref: P = { x: lerp((px / pl) * own, want.x, hold), y: lerp((py / pl) * own, want.y, hold) };
    const s = bend(shoulder, target, l1, l2, pref);
    // From its own elbow to that one little by little.
    const first = smoother(clamp(hold / 0.5));
    elbow = mixP(elbow, s.elbow, first);
    grip = s.hand;
    const out = (goal?.out ?? 0) * smoother(clamp(goal?.weight ?? 0)) * (1 - ramp(prof, 0.45, 0.9));
    if (out > 0) elbow = mixP(elbow, outElbow(shoulder, grip, k, l2), out);
    // A hand at the eyes: the elbow hangs down and out from it, so the forearm leaves the mouth free.
    const high = smoother(clamp(reach.on)) * ramp(reach.up, 0.45, 0.8);
    if (high > 0) {
      const outX = lerp(k, -side, ramp(prof, 0.1, 0.45));
      const want2: P = { x: grip.x + outX * lerp(106, 92, ramp(prof, 0.1, 0.45)), y: grip.y + lerp(78, 94, ramp(prof, 0.1, 0.45)) };
      const lim = (e: P): P => {
        const dx = e.x - shoulder.x;
        const dy = e.y - shoulder.y;
        const far2 = Math.hypot(dx, dy) || 1;
        return far2 <= l1 ? e : { x: shoulder.x + (dx / far2) * l1, y: shoulder.y + (dy / far2) * l1 };
      };
      const e = lim(want2);
      const back2 = Math.hypot(grip.x - e.x, grip.y - e.y);
      // Never longer than the bone: the hand comes to the elbow if it has to.
      if (back2 > l2) grip = mixP(grip, { x: e.x + ((grip.x - e.x) / back2) * l2, y: e.y + ((grip.y - e.y) / back2) * l2 }, high);
      elbow = mixP(elbow, e, high);
    }
    // A hand this close to its shoulder: the elbow hangs and the arm is seen from the front, shorter.
    const folded = (1 - high) * Math.max(ramp(inward, 0.5, 0.75) * inW, smoother(aim) * (1 - ramp(Math.hypot(target.x - shoulder.x, target.y - shoulder.y), 70, 150)));
    if (folded > 0) {
      const hung: P = { x: shoulder.x + lerp(k * 26, -side * (far ? 46 : 34), (1 - Math.cos(theta)) / 0.69), y: shoulder.y + 97 };
      // As far as both bones allow.
      const base = elbow;
      const fits = (t: number) => {
        const e = mixP(base, hung, t);
        return Math.hypot(e.x - shoulder.x, e.y - shoulder.y) <= l1 && Math.hypot(e.x - grip.x, e.y - grip.y) <= l2;
      };
      let lo = 0;
      let hi = folded;
      if (fits(folded)) lo = folded;
      else for (let i = 0; i < 12; i++) fits((lo + hi) / 2) ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
      elbow = mixP(base, hung, lo);
    }
  }

  // The far arm comes out from behind the chest: its elbow is past the edge of the body.
  const behind = far && !back ? Math.max(smoother(clamp(reach.on)), smoother(clamp(goal?.weight ?? 0))) * ramp(prof, 0.25, 0.6) : 0;
  if (behind > 0) {
    const ahead2: P = { x: CX + side * (tw / 2 + 26), y: Math.max(shoulder.y + 66, Math.min(grip.y + 66, shoulder.y + 96)) };
    const base = elbow;
    const fits = (t: number) => {
      const e = mixP(base, ahead2, t);
      return Math.hypot(e.x - shoulder.x, e.y - shoulder.y) <= BONE && Math.hypot(e.x - grip.x, e.y - grip.y) <= BONE + PALM;
    };
    let lo = 0;
    let hi = behind;
    if (fits(hi)) lo = hi;
    else for (let i = 0; i < 12; i++) fits((lo + hi) / 2) ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
    elbow = mixP(base, ahead2, lo);
  }

  // A hand that doesn't go to the face stays clear of the head: the whole arm comes down until it is.
  const free = (1 - ramp(reach.on, 0, 0.3)) * (1 - ramp(goal ? goal.weight : 0, 0, 0.3)) * (1 - ramp(inward, 0, 0.12)) * (1 - clamp(l.deep ?? 0));
  if (free > 0 && !back) {
    const turnBy = clearHead(r, d, shoulder, grip) * free;
    if (turnBy) {
      elbow = spin(elbow, shoulder, turnBy);
      grip = spin(grip, shoulder, turnBy);
    }
  }

  const angle = Math.atan2(grip.y - elbow.y, grip.x - elbow.x);
  const wrist: P = { x: grip.x - Math.cos(angle) * PALM, y: grip.y - Math.sin(angle) * PALM };
  // The thumb looks to the body and up from the front, and forwards from the side.
  const toX = lerp(-k, side, ramp(prof, 0.1, 0.5));
  const thumb = clamp((-Math.sin(angle) * toX - Math.cos(angle) * 0.5) * 2.4, -1, 1);
  return {
    k, shoulder, elbow, wrist, grip, angle, hand: handOf(l), thumb,
    front: back ? 0 : far ? lerp(1 - ramp(prof, 0.06, 0.34), 1, smoother(clamp(Math.max((inward - 0.18) * 7, reach.on * 2, goal ? goal.weight * 2 : 0)))) : 1,
    raised, behind,
    over: !back && (reach.on > 0.12 || (goal !== null && goal.over && goal.weight > 0.12)),
    dim: back ? 1 : far ? ramp(prof, 0.1, 0.45) : 0,
  };
}

/** An arm that swings forwards and back as the body has it, seen with the body turned: evenly from every angle. */
function inDepth(shoulder: P, l: Limb, k: number, turn: number): { elbow: P; grip: P } {
  const yaw = rad(turn * 72);
  const seen = (from: P, length: number, across: number, forwards: number): P => {
    const flat = Math.sqrt(1 - across * across);
    const x = across * k * Math.cos(yaw) + Math.sin(rad(forwards)) * flat * Math.sin(yaw);
    return { x: from.x + x * length, y: from.y + Math.cos(rad(forwards)) * flat * length };
  };
  const elbow = seen(shoulder, BONE, Math.sin(rad(l.out + 8)), l.swing);
  // The forearm comes in a little, so that from the front it never disappears behind its own hand.
  return { elbow, grip: seen(elbow, BONE + PALM, -0.26, l.swing + l.bend) };
}

/**
 * An elbow out at its side for a hand in front of the body: the forearm comes towards the camera, so it's
 * seen shorter. As high as the forearm lets it.
 */
function outElbow(shoulder: P, hand: P, k: number, forearm: number): P {
  const at = (a: number): P => ({ x: shoulder.x + Math.cos(rad(a)) * BONE * 0.97 * k, y: shoulder.y + Math.sin(rad(a)) * BONE * 0.97 });
  let lo = 34;
  let hi = 88;
  const reaches = (a: number) => Math.hypot(at(a).x - hand.x, at(a).y - hand.y) <= forearm - 1;
  if (reaches(lo)) return at(lo);
  for (let i = 0; i < 12; i++) reaches((lo + hi) / 2) ? (hi = (lo + hi) / 2) : (lo = (lo + hi) / 2);
  return at(hi);
}

/** From `a` to `b`, going round by below when the straight way would cross the shoulder. */
function around(o: P, a: P, b: P, t: number): P {
  const straight = mixP(a, b, t);
  if (t <= 0 || t >= 1) return straight;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = clamp(((o.x - a.x) * dx + (o.y - a.y) * dy) / (dx * dx + dy * dy || 1));
  const near = 1 - ramp(Math.hypot(a.x + dx * along - o.x, a.y + dy * along - o.y), 55, 115);
  if (near <= 0) return straight;
  const angle = lerp(Math.atan2(a.x - o.x, a.y - o.y), Math.atan2(b.x - o.x, b.y - o.y), t);
  const far = lerp(Math.hypot(a.x - o.x, a.y - o.y), Math.hypot(b.x - o.x, b.y - o.y), t);
  return mixP(straight, { x: o.x + Math.sin(angle) * far, y: o.y + Math.cos(angle) * far }, near);
}

/** Where a resting hand is: a point of the chest that turns with the body. */
function restOf(r: Rig, k: number, l: Limb, inward: number, shoulderY: number, theta: number): P {
  const across = k * r.tw * lerp(0.42, -0.2, inward);
  // Hands on the hips are at the sides; the others, in front of the chest.
  const depth = lerp(r.tw * 0.06, Math.max(r.tw * 0.34, 64), ramp(inward, 0.14, 0.38));
  const bent = Math.min(l.bend, 150) * lerp(0.45, 1, ramp(inward, 0.45, 0.8));
  const y = shoulderY + Math.cos(rad(l.out)) * BONE + 44 - Math.sin(rad(bent) * 0.62) * 150;
  // Never up on the chin: resting hands are for the chest.
  return { x: CX + across * Math.cos(theta) + r.side * depth * Math.sin(theta) + r.turn * 4, y: Math.max(y, r.neck.y + 72 + 8 * ramp(inward, 0.8, 1)) };
}

/** A spot of the face: chin, mouth or brow, towards the side of its own hand. */
function faceSpot(r: Rig, k: number, reach: Reach): P {
  const chin = 40;
  const x = r.turn * r.W * 0.2 + k * reach.out * (1 - r.prof * 0.35);
  return r.onHead({ x, y: lerp(chin, -r.H * 0.5, reach.up) });
}

const spin = (p: P, o: P, a: number): P => ({
  x: o.x + (p.x - o.x) * Math.cos(a) - (p.y - o.y) * Math.sin(a),
  y: o.y + (p.x - o.x) * Math.sin(a) + (p.y - o.y) * Math.cos(a),
});

/** Is a hand at `p` on the head (hair and hat included)? Under 1 it is. */
export function headDistance(r: Rig, d: RigDesign, p: P): number {
  const c = r.onHead({ x: 0, y: -r.H * 0.48 });
  // The nose and a moustache stick out of the side it looks to.
  const rx = (r.W / 2) * headWidth(d) + HAND_R + ((p.x - c.x) * r.side > 0 ? (d.hat === "cap" || d.beard === "moustache" || d.beard === "full" ? 56 : 22) * r.prof : 0);
  const ry = r.H * 0.5 + HAND_R;
  return Math.hypot((p.x - c.x) / rx, (p.y - c.y) / ry);
}

/** Radians to bring an arm down around its shoulder until the hand is off the head. */
function clearHead(r: Rig, d: RigDesign, shoulder: P, grip: P): number {
  const far = Math.hypot(grip.x - shoulder.x, grip.y - shoulder.y);
  // From straight down: how far up it has gone, and to which side.
  const a = Math.atan2(grip.x - shoulder.x, grip.y - shoulder.y);
  const way = a < 0 ? -1 : 1;
  const on = (v: number) => headDistance(r, d, { x: shoulder.x + Math.sin(v) * far * way, y: shoulder.y + Math.cos(v) * far }) < 1;
  // The first height, going up, where the hand would touch the head.
  const step = rad(3);
  let lo = rad(40);
  if (Math.abs(a) <= lo) return 0;
  let hi = lo;
  while (hi < Math.PI && !on(hi)) {
    lo = hi;
    hi += step;
  }
  if (hi >= Math.PI) return 0;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (on(mid)) hi = mid;
    else lo = mid;
  }
  // Straight up there is no side to come down by.
  return Math.abs(a) > lo ? (Math.abs(a) - lo) * way * (1 - ramp(Math.abs(a), 2.86, 3.12)) : 0;
}
