// How an animal with four legs moves: plain numbers for each bone, a pure function of where it is in its step.
// The feet are sent to where they go and the bones follow, so a foot on the ground stays there.
import { clamp, lerp, smoother, type Vec3 } from "../math";
import type { Joint } from "./mesh";

/** y and z: legs move in that plane. An angle goes from up to ahead. */
type P = { y: number; z: number };
const P = (v: Vec3): P => ({ y: v[1], z: v[2] });
const sub = (a: P, b: P): P => ({ y: a.y - b.y, z: a.z - b.z });
const add = (a: P, b: P): P => ({ y: a.y + b.y, z: a.z + b.z });
const spin = (p: P, a: number): P => ({ y: p.y * Math.cos(a) - p.z * Math.sin(a), z: p.y * Math.sin(a) + p.z * Math.cos(a) });
const angleOf = (p: P) => Math.atan2(p.z, p.y);
const size = (p: P) => Math.hypot(p.y, p.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (u: number) => ((u % 1) + 1) % 1;

export type Leg = "FL" | "FR" | "HL" | "HR";
export const LEGS: readonly Leg[] = ["FL", "FR", "HL", "HR"];

/** A gait: where each leg is in the cycle, how long it stays down, and what the body does. */
export type Gait = { offset: Record<Leg, number>; duty: number; half: number; lift: number; bob: number; pitch: number; flex: number };
// Half the way of a foot on the ground and how high it comes, in lengths of a leg.
const WALK: Gait = { offset: { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 }, duty: 0.64, half: 0.34, lift: 0.13, bob: 0.012, pitch: 0.012, flex: 0.01 };
const TROT: Gait = { offset: { HL: 0, FL: 0.5, HR: 0.5, FR: 1 }, duty: 0.46, half: 0.42, lift: 0.22, bob: 0.045, pitch: 0.01, flex: 0.02 };
const GALLOP: Gait = { offset: { HL: 0, FL: 0.52, HR: 0.1, FR: 0.64 }, duty: 0.3, half: 0.54, lift: 0.34, bob: 0.07, pitch: 0.13, flex: 0.2 };

const mixGait = (a: Gait, b: Gait, t: number): Gait => ({
  offset: Object.fromEntries(LEGS.map((l) => [l, lerp(a.offset[l], b.offset[l], t)])) as Record<Leg, number>,
  duty: lerp(a.duty, b.duty, t), half: lerp(a.half, b.half, t), lift: lerp(a.lift, b.lift, t), bob: lerp(a.bob, b.bob, t), pitch: lerp(a.pitch, b.pitch, t), flex: lerp(a.flex, b.flex, t),
});

/** `pace` is the speed in lengths of a leg a second: about 1.6 walks, 4.5 trots, 9 gallops. `long` stretches each step. */
export function gaitAt(pace: number, long = 1): Gait {
  const g = mixGait(mixGait(WALK, TROT, smoother((pace - 2.4) / 1.6)), GALLOP, smoother((pace - 6) / 2.2));
  // A slow walk takes short steps.
  return { ...g, half: g.half * lerp(0.45, 1, clamp(pace / 1.4)) * long, lift: g.lift * lerp(0.6, 1, clamp(pace / 1.2)) };
}

/** Lengths of a leg that a whole cycle takes it: as far as a foot goes back while it's down. */
export const strideOf = (pace: number, long = 1): number => {
  const g = gaitAt(pace, long);
  return (2 * g.half) / g.duty;
};

export type Quadruped = {
  joints: readonly Joint[];
  /** Names of the joints of a leg, from its root to its toe. */
  leg: (l: Leg) => readonly [string, string, string, string];
  /** Length of a leg, metres. */
  reach: number;
  /** Joints of the tail from its root, and of the neck up to the head. */
  tail: readonly string[];
  /** How far it opens its mouth when it runs. */
  pants?: number;
  /** Ears, if they move. */
  ears?: readonly string[];
  sit?: { pelvisDown: number; pelvisBack: number; pitch: number; hindForward: number; neck: number };
  lie?: { down: number };
  eat?: { neck: number; head: number; chest: number; down: number };
};

export type Action = "stand" | "sit" | "lie" | "eat";

export type AnimalPose = {
  /** How it goes: pace in legs a second, and where in the cycle (0..1). */
  pace: number;
  phase: number;
  /** 0..1 of each action over standing. */
  sit: number;
  lie: number;
  eat: number;
  /** Radians. Positive looks to its left and up. */
  lookYaw: number;
  lookPitch: number;
  /** 0..1 */
  mouth: number;
  /** Seconds, for what it does by itself. */
  time: number;
  /** -1..1 how happy: the tail goes up and wags. */
  mood: number;
  seed: number;
  /** Steps this many times as long as the drawn animal's: a real dog reaches further and steps slower. */
  long?: number;
};

/** What the bones turn (radians, around x, y, z) and where the root is. */
export type Bones = { root: Vec3; turn: Record<string, Vec3> };

/** Where a toe is in its own cycle, from where it stands: forwards and up, in lengths of a leg, and how it tips. */
export function toeAt(u: number, g: Gait): { z: number; y: number; tip: number } {
  if (u < g.duty) {
    const v = u / g.duty;
    return { z: g.half * (1 - 2 * v), y: 0, tip: 0.5 * smoother(clamp((v - 0.72) / 0.28)) };
  }
  const v = (u - g.duty) / (1 - g.duty);
  return { z: lerp(-g.half, g.half, smoother(v)), y: g.lift * Math.sin(Math.PI * v) ** 1.15, tip: lerp(0.5, 0, smoother(v * 1.3)) + 0.75 * Math.sin(Math.PI * clamp(v * 1.15)) };
}

export function bonesOf(q: Quadruped, p: AnimalPose): Bones {
  const at = Object.fromEntries(q.joints.map((j) => [j.name, j.at])) as Record<string, Vec3>;
  const turn: Record<string, Vec3> = {};
  const moving = smoother(clamp(p.pace / 0.5));
  const g = gaitAt(p.pace, p.long ?? 1);
  const L = q.reach;
  const still = 1 - moving;
  const sit = p.sit * still;
  const lie = p.lie * still;
  const eat = p.eat * still;
  const t = p.time + p.seed * 3.7;
  const breath = Math.sin(t * 1.9) * still;
  const a = p.phase * Math.PI * 2;
  const run = smoother((p.pace - 6) / 2.2);

  // The body: two beats a cycle up to the trot, one in the gallop.
  const bob = lerp(Math.cos(2 * a + 0.6), Math.cos(a + 0.9), run) * g.bob * L * moving;
  const rock = Math.sin(a + 0.4) * g.pitch * moving;
  const flex = Math.sin(a - 0.5) * g.flex * moving;
  const sitSpec = q.sit ?? { pelvisDown: 0, pelvisBack: 0, pitch: 0, hindForward: 0, neck: 0 };
  const eatSpec: NonNullable<Quadruped["eat"]> = q.eat ?? { neck: 0, head: 0, chest: 0, down: 0 };
  // Long steps need lower hips.
  const crouch = moving * Math.max(0, g.half - 0.3) * 0.65 * L * (1 - run * 0.6);
  const down = crouch + sit * sitSpec.pelvisDown + lie * (q.lie?.down ?? 0) + eat * eatSpec.down * 0.3;
  const pelvisTurn = -rock - sit * sitSpec.pitch + flex * 0.5;
  const chestTurn = -flex + breath * 0.006 + sit * sitSpec.pitch * 0.16 + eat * eatSpec.chest;
  const root: Vec3 = [Math.sin(a) * 0.012 * L * moving * (1 - run), bob - down, -sit * sitSpec.pelvisBack];
  turn.pelvis = [pelvisTurn, 0, Math.sin(a + 0.3) * 0.035 * moving * (1 - run)];
  turn.chest = [chestTurn, 0, -Math.sin(a + 0.3) * 0.05 * moving * (1 - run)];

  // Neck and head. The head stays level as the body rocks, and nods a little.
  const body = pelvisTurn + chestTurn;
  const nod = Math.sin(2 * a + 1.8) * 0.045 * moving * (1 - run) + Math.sin(a + 2.2) * 0.1 * run * moving;
  const glance = still * (Math.sin(t * 0.43) * 0.16 + Math.sin(t * 0.97 + 1.3) * 0.08);
  const neckTurn = -body * 0.55 + nod + run * 0.34 * moving + eat * eatSpec.neck + sit * sitSpec.neck + breath * 0.012 - p.lookPitch * 0.4 + lie * 0.1;
  const headTurn = -body * 0.45 - nod * 0.7 - run * 0.24 * moving + eat * eatSpec.head - sit * sitSpec.neck * 0.6 - p.lookPitch * 0.6 + eat * Math.sin(t * 5.2) * 0.05;
  turn.neck = [neckTurn, p.lookYaw * 0.45 + glance * 0.5 * (1 - eat), 0];
  turn.head = [headTurn, p.lookYaw * 0.55 + glance * 0.5 * (1 - eat), Math.sin(t * 0.31) * 0.05 * still];
  turn.jaw = [Math.max(p.mouth * 0.5, run * moving * (q.pants ?? 0), eat * (0.12 + 0.12 * Math.sin(t * 7))), 0, 0];

  // The tail wags with the mood and follows the body.
  q.tail.forEach((name, i) => {
    const k = i / Math.max(1, q.tail.length - 1);
    const wag = Math.sin(t * lerp(1.1, 10.5, clamp(p.mood)) - i * 0.75) * lerp(0.1, 0.42, clamp(p.mood)) * (0.5 + k);
    turn[name] = [(-p.mood * 0.22 + Math.sin(a * 2 - i * 0.8) * 0.07 * moving - run * 0.3 * moving) * (i ? 0.5 : 1) + sit * (i ? 0.1 : 0.5), wag * (1 - run * 0.8), 0];
  });
  q.ears?.forEach((name, i) => {
    // A flick now and then.
    const flick = Math.max(0, Math.sin(t * 0.83 + i * 2.4 + p.seed)) ** 24 * Math.sin(t * 26);
    turn[name] = [-run * moving * 0.5 + Math.cos(2 * a - 1) * 0.12 * moving + flick * 0.25, 0, flick * 0.2 * (name.endsWith("L") ? 1 : -1)];
  });

  // Where each leg's root is now.
  const pelvis = P(at.pelvis);
  const pelvisNow = add(pelvis, { y: root[1], z: root[2] });
  const chestNow = add(pelvisNow, spin(sub(P(at.chest), pelvis), pelvisTurn));
  for (const l of LEGS) {
    const front = l[0] === "F";
    const [n0, n1, n2, n3] = q.leg(l);
    const [j0, j1, j2, j3] = [n0, n1, n2, n3].map((n) => P(at[n]));
    const from = front ? add(chestNow, spin(sub(j0, P(at.chest)), body)) : add(pelvisNow, spin(sub(j0, pelvis), pelvisTurn));
    const step = toeAt(frac(p.phase - g.offset[l] + 1), g);
    let target: P = { y: j3.y + step.y * L * moving, z: j3.z + step.z * L * moving };
    const tip = step.tip * moving;
    if (!front) target = { y: target.y, z: target.z + sit * sitSpec.hindForward };
    // Lying down, the legs fold under it or ahead.
    if (lie > 0) target = { y: lerp(target.y, j3.y + 0.005, lie), z: target.z + lie * L * (front ? 0.5 : 0.66) };
    // It stands on its toe: how the last bone leans.
    const restFoot = sub(j3, j2);
    const flat = front ? lie * 1.22 : sit * 1.0 + lie * 1.15;
    // Pushing off, and in the air, the toe stays behind; lying, it goes ahead.
    const foot = spin(restFoot, tip * (front ? 0.95 : 0.8) - flat);
    let ankle = sub(target, foot);
    const l1 = size(sub(j1, j0));
    const l2 = size(sub(j2, j1));
    let d = sub(ankle, from);
    const far = clamp(size(d), Math.abs(l1 - l2) + 0.004, l1 + l2 - 0.0015);
    const dir = angleOf(d);
    d = { y: Math.cos(dir) * far, z: Math.sin(dir) * far };
    ankle = add(from, d);
    const inside = Math.acos(clamp((l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), -1, 1));
    // It bends the way it does at rest.
    const rest = sub(j2, j0);
    const side = Math.sign(wrap(angleOf(sub(j1, j0)) - angleOf(rest))) || 1;
    const knee = add(from, spin({ y: Math.cos(dir) * l1, z: Math.sin(dir) * l1 }, side * inside));
    const r1 = wrap(angleOf(sub(knee, from)) - angleOf(sub(j1, j0)));
    const r2 = wrap(angleOf(sub(ankle, knee)) - angleOf(sub(j2, j1)));
    const r3 = wrap(angleOf(sub(target, ankle)) - angleOf(restFoot));
    const under = front ? body : pelvisTurn;
    turn[n0] = [r1 - under, 0, 0];
    turn[n1] = [r2 - r1, 0, 0];
    turn[n2] = [r3 - r2, 0, 0];
    // The paw stays flat while it carries weight, and hangs when it's up.
    turn[n3] = [-r3 + clamp(step.y * 6) * moving * 0.7, 0, 0];
  }
  return { root, turn };
}
