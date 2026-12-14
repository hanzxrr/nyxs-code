// Legs for models that came without a walk: each foot is sent where the kit's own steps put it, and the bones of
// the leg turn in the plane of the body until the foot is there. Any skeleton, whatever its bones' own axes.
import * as THREE from "three";
import { clamp, lerp, smoother } from "../math";
import { DUTY, halfStep, strideOf as birdStrideOf } from "./steps";
import { gaitAt, strideOf, toeAt, type Leg } from "./motion";

/** A leg of a model: its bones from the hip down, and where its foot is. */
export type LegSpec = {
  /** Bones that turn, from the top of the leg to the last one before the foot. */
  chain: readonly string[];
  /** The bone at the foot (a paw, a toe) whose place is the foot's. Default: the last of the chain. */
  tip?: string;
  /** A control bone that carries the paw apart from the leg (a rig's IK bone): moved to the foot too. */
  ik?: string;
  /** Front (F) or hind (H) leg, left (L) or right (R); a bird's two legs are "HL" and "HR". */
  leg: Leg;
};

export type LegsSpec = {
  /** Four legs walk, trot and gallop; two legs step one after the other. */
  legs: readonly LegSpec[];
  /** Times longer steps than the kit's own animals take. */
  long?: number;
  /** Bones of the back, from the hips to the chest: sitting, they bend it into a curve instead of tipping it whole. */
  spine?: readonly string[];
  /** Skin left on a bone that moves with no leg (claws): given to the nearest of these bones. */
  loose?: { bone: string; to: readonly string[] };
};

type LegRig = {
  spec: LegSpec;
  bones: THREE.Object3D[];
  tip: THREE.Object3D;
  /** Where the foot is, in the bone at the end of the chain (so it moves with it). */
  tipLocal: THREE.Vector3;
  ik?: THREE.Object3D;
  /** The ik bone from the foot, in the holder's space. */
  ikFromTip: THREE.Vector3;
  /** Where the foot rests, in the holder's space. */
  rest: THREE.Vector3;
  /** Which way the paw looks at rest, in the holder's space: flat on the ground. */
  pawRest: THREE.Quaternion;
  /** How far the skin goes out from the joint that rests on the ground when the leg folds (the hock, the elbow). */
  pad: number;
  /** The foot and the paw are one piece, held by one bone: it can't lie down without its paw looking up, so it stays upright. */
  solid: boolean;
  /** Where that joint is from the foot, standing, in the holder's space. */
  over: THREE.Vector3;
  /** A solid leg folded: how far ahead of the hip its hock goes, sitting and lying. */
  ahead: { sit: number; lie: number };
};

/** The tail, bone by bone: each with the point where the next one starts and how high that goes for its skin to touch the ground. */
type TailRig = { bone: THREE.Object3D; end: THREE.Vector3; pad: { sit: number; lie: number } }[];

export type LegsRig = {
  legs: LegRig[];
  spec: LegsSpec;
  /** Height of the hips at rest, in the holder's space. */
  hip: number;
  /** Length of the body, front feet to hind feet. */
  base: number;
  spine: THREE.Object3D[];
  tail: TailRig;
  /**
   * Measured on its own skin: how far it tips back to sit (radians), and how far it goes down to lie and then tips back,
   * until it touches the ground.
   */
  settled: { sit: number; lie: number; lean: number };
  /** The few points of its skin that touch the ground sitting or lying. */
  touch: Skin;
};

/** Skin of a model, as points that follow its bones; `rear` for what is behind the middle of the back. */
type Skin = { mesh: THREE.SkinnedMesh; index: number; bone: THREE.Object3D; rear?: boolean }[];

/** The points of the skin and the bone that holds each one most. */
function skinOf(holder: THREE.Object3D, keep: (bone: THREE.Object3D) => boolean): Skin {
  const all: Skin = [];
  holder.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const at = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    for (let i = 0; i < at.count; i++) {
      let k = 0;
      for (let j = 1; j < 4; j++) if (weight.getComponent(i, j) > weight.getComponent(i, k)) k = j;
      const bone = mesh.skeleton.bones[at.getComponent(i, k)];
      if (bone && keep(bone)) all.push({ mesh, index: i, bone });
    }
  });
  return all;
}

const pointOf = (s: Skin[number], out: THREE.Vector3) => s.mesh.getVertexPosition(s.index, out).applyMatrix4(s.mesh.matrixWorld);

/**
 * How thick a bone's skin is on the side that goes to the ground when the line between two points lies along it
 * (pointing ahead, or back as a tail does): the 95th in 100, seen from the side.
 */
function thickness(holder: THREE.Object3D, skin: Skin, bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, ahead: 1 | -1): number {
  const dz = to.z - from.z;
  const dy = to.y - from.y;
  const long = Math.hypot(dz, dy) || 1;
  const p = new THREE.Vector3();
  const off: number[] = [];
  for (const s of skin) {
    if (s.bone !== bone) continue;
    holder.worldToLocal(pointOf(s, p));
    const along = ((p.z - from.z) * dz + (p.y - from.y) * dy) / long;
    if (along > -0.15 * long && along < 1.1 * long) off.push((ahead * ((p.z - from.z) * dy - (p.y - from.y) * dz)) / long);
  }
  off.sort((a, b) => a - b);
  return off.length ? Math.max(0, off[Math.floor(off.length * 0.95)]) : 0;
}

/** Skin bound to a bone no leg moves goes to the nearest foot: a dog's hind claws stayed behind when it walked. */
export function bindLoose(root: THREE.Object3D, loose: NonNullable<LegsSpec["loose"]>) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || mesh.geometry.userData.boundLoose) return;
    const named = (n: string) => mesh.skeleton.bones.findIndex((b) => b.name === THREE.PropertyBinding.sanitizeNodeName(n));
    const from = named(loose.bone);
    const to = loose.to.map(named).filter((i) => i >= 0);
    if (from < 0 || !to.length) return;
    // Every copy of the model shares its geometry: done once.
    mesh.geometry.userData.boundLoose = true;
    const at = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    const feet = to.map((i) => mesh.skeleton.bones[i].getWorldPosition(new THREE.Vector3()));
    const p = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
      for (let j = 0; j < 4; j++) {
        if (at.getComponent(i, j) !== from || weight.getComponent(i, j) <= 0) continue;
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        const near = feet.reduce((a, f, k) => (f.distanceToSquared(p) < feet[a].distanceToSquared(p) ? k : a), 0);
        at.setComponent(i, j, to[near]);
      }
    }
    at.needsUpdate = true;
  });
}

type Parts = {
  /** The bones the tail and the neck hang from. */
  tail?: THREE.Object3D;
  neck?: THREE.Object3D;
  /** Sets the bones as its standing clip has them at a moment of it, 0..1: how much it sways while it sits. */
  sway?: (u: number) => void;
};

/**
 * Finds the legs' bones and remembers where the feet rest. Call with the model in its rest pose. `tilt` is the group
 * that tips the whole body.
 */
export function buildLegs(holder: THREE.Object3D, spec: LegsSpec, tilt?: THREE.Object3D, parts: Parts = {}): LegsRig | null {
  holder.updateMatrixWorld(true);
  const find = (n: string) => holder.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n)) ?? null;
  const legs: LegRig[] = [];
  const w = new THREE.Vector3();
  for (const l of spec.legs) {
    const bones = l.chain.map(find);
    if (bones.some((b) => !b)) return null;
    const end = bones[bones.length - 1]!;
    const tip = (l.tip ? find(l.tip) : null) ?? end;
    const ik = l.ik ? (find(l.ik) ?? undefined) : undefined;
    // The foot: the ik bone if there is one (the paw hangs from it), else the tip bone.
    const footWorld = (ik ?? tip).getWorldPosition(new THREE.Vector3());
    const tipLocal = end.worldToLocal(footWorld.clone());
    const rest = holder.worldToLocal(footWorld.clone());
    const ikFromTip = ik ? holder.worldToLocal(ik.getWorldPosition(w).clone()).sub(rest) : new THREE.Vector3();
    const pawRest = holder.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(tip.getWorldQuaternion(new THREE.Quaternion()));
    legs.push({ spec: l, bones: bones as THREE.Object3D[], tip, tipLocal, ik, ikFromTip, rest, pawRest, pad: 0, solid: false, over: new THREE.Vector3(), ahead: { sit: 0, lie: 0 } });
  }
  const hips = legs.map((g) => holder.worldToLocal(g.bones[0].getWorldPosition(w).clone()).y);
  const fronts = legs.filter((g) => g.spec.leg[0] === "F").map((g) => g.rest.z);
  const hinds = legs.filter((g) => g.spec.leg[0] === "H").map((g) => g.rest.z);
  const base = fronts.length && hinds.length ? Math.max(...fronts) - Math.min(...hinds) : 0;
  const rig: LegsRig = {
    legs, spec, base, tail: [], settled: { sit: 0, lie: 0, lean: 0 }, touch: [],
    hip: Math.max(1e-3, Math.max(...hips) - Math.min(...legs.map((g) => g.rest.y))),
    spine: (spec.spine ?? []).map(find).filter((b): b is THREE.Object3D => !!b),
  };
  if (legs.length === 4 && tilt) measure(rig, holder, tilt, parts);
  return rig;
}

/** What sitting and lying need to know of this body, taken from its skin once: thicknesses, the tail and how far down. */
function measure(rig: LegsRig, holder: THREE.Object3D, tilt: THREE.Object3D, parts: Parts) {
  const local = (b: THREE.Object3D) => holder.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const skin = skinOf(holder, () => true);
  for (const g of rig.legs) {
    const joint = g.spec.leg[0] === "H" ? 2 : 1;
    const bone = g.bones[joint];
    const paw = g.ik ?? g.tip;
    const own = new Set<THREE.Object3D>();
    if (paw !== bone) paw.traverse((o) => own.add(o));
    g.solid = !skin.some((s) => own.has(s.bone));
    if (bone) g.over.copy(local(bone)).sub(g.rest);
    if (bone) g.pad = thickness(holder, skin, bone, local(bone), g.rest, 1);
  }
  for (let b: THREE.Object3D | undefined = parts.tail; b; ) {
    const next: THREE.Object3D | undefined = b.children.find((c) => (c as THREE.Bone).isBone);
    const from = local(b);
    let end = next ? local(next) : from.clone();
    if (!next) {
      // The last one goes on to the tip of the hair.
      const p = new THREE.Vector3();
      for (const s of skin) if (s.bone === b && holder.worldToLocal(pointOf(s, p)).distanceTo(from) > end.distanceTo(from)) end = p.clone();
    }
    const pad = thickness(holder, skin, b, from, end, -1);
    rig.tail.push({ bone: b, end: b.worldToLocal(holder.localToWorld(end.clone())), pad: { sit: pad, lie: pad } });
    b = next;
  }
  // What comes down: the body and its haunches. The front legs, the feet, the tail and the neck find their own way.
  const apart = new Set<THREE.Object3D>();
  const hind = rig.legs.filter((g) => g.spec.leg[0] === "H");
  for (const b of [...rig.legs.map((g) => (g.spec.leg[0] === "H" ? g.bones[2] : g.bones[0])), ...rig.legs.map((g) => g.ik), parts.tail, parts.neck]) b?.traverse((o) => apart.add(o));
  const elbows = new Set(rig.legs.filter((g) => g.spec.leg[0] === "F").flatMap((g) => g.bones));
  // The skin of the tail's first bone is the rump's too, up to where the tail comes out: sitting, it rests on it.
  const rump = parts.tail ? local(parts.tail).z : 0;
  const root = new Set(skin.filter((s) => s.bone === parts.tail && holder.worldToLocal(pointOf(s, new THREE.Vector3())).z > rump));
  const body = skin.filter((s) => !apart.has(s.bone) || elbows.has(s.bone) || root.has(s));
  // Some models carry leftovers, many points within a hair that draw nothing: they would pass for a belly near the ground.
  const p = new THREE.Vector3();
  const spot = (s: Skin[number]) => pointOf(s, p).toArray().map((v) => Math.round(v / (rig.hip * 0.01))).join();
  const crowd = new Map<string, number>();
  for (const s of body) crowd.set(spot(s), (crowd.get(spot(s)) ?? 0) + 1);
  const whole = body.filter((s) => crowd.get(spot(s))! < 30);
  const every = Math.max(1, Math.ceil(whole.length / 2500));
  const trunk = whole.filter((_, i) => i % every === 0);
  if (!trunk.length) return;
  const middle = rig.legs.reduce((sum, g) => sum + local(g.bones[0]).z, 0) / rig.legs.length;
  for (const s of trunk) s.rear = holder.worldToLocal(pointOf(s, p)).z < middle;
  const before: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  tilt.traverse((o) => {
    if (o === tilt || (o as THREE.Bone).isBone) before.push({ o, p: o.position.clone(), q: o.quaternion.clone() });
  });
  const back = () => {
    for (const b of before) {
      b.o.position.copy(b.p);
      b.o.quaternion.copy(b.q);
    }
    holder.updateMatrixWorld(true);
  };
  const tailSkin = rig.tail.map((b) => skin.filter((s) => s.bone === b.bone));
  const lowest = (how: "sit" | "lie", keep = false, moment?: number) => {
    if (moment !== undefined) parts.sway?.(moment);
    const pose: LegsPose = { speed: 0, phase: 0, sit: 0, lie: 0, time: 0, [how]: 1 };
    const { pitch } = settleBody(rig, holder, tilt, pose);
    // Lying, its hocks stay behind the hips: ahead of them the haunches would fold over and the rump break in two.
    if (moment === undefined) for (const g of hind) if (g.solid) g.ahead[how] = easiest(g, holder, how === "lie" ? 0 : 1);
    layTail(rig, holder, pose);
    setLegs(rig, holder, { ...pose, pitch });
    const low = { front: Infinity, rear: Infinity };
    const at = trunk.filter((s) => !(how === "lie" ? root.has(s) : elbows.has(s.bone))).map((s) => ({ s, y: holder.worldToLocal(pointOf(s, p)).y }));
    for (const { s, y } of at) low[s.rear ? "rear" : "front"] = Math.min(low[s.rear ? "rear" : "front"], y);
    if (keep) rig.touch.push(...at.sort((a, b) => a.y - b.y).slice(0, 40).map((x) => x.s));
    back();
    return low;
  };
  const until = (what: keyof LegsRig["settled"], most: number, clear: () => boolean) => {
    let a = 0;
    let b = most;
    for (let i = 0; i < 12; i++) {
      rig.settled[what] = (a + b) / 2;
      if (clear()) a = rig.settled[what];
      else b = rig.settled[what];
    }
    rig.settled[what] = a;
  };
  for (const [how, most] of [["sit", 1.25], ["lie", rig.hip]] as const) {
    if (how === "sit") until("sit", most, () => Math.min(...Object.values(lowest("sit"))) > 0);
    else {
      // Down until the chest and the elbows touch; then back round the shoulders, until the rump does.
      until("lie", most, () => Math.min(...Object.values(lowest("lie"))) > 0);
      until("lean", 0.7, () => lowest("lie").rear > 0);
    }
    lowest(how);
    // The tail's skin may hang to one side of its bones: each end goes up or down until its own piece just touches.
    for (let i = 0; i < 10; i++) {
      const pose: LegsPose = { speed: 0, phase: 0, sit: 0, lie: 0, time: 0, [how]: 1 };
      settleBody(rig, holder, tilt, pose);
      layTail(rig, holder, pose);
      rig.tail.forEach((b, k) => {
        let low = Infinity;
        let z = 0;
        for (const s of tailSkin[k]) {
          holder.worldToLocal(pointOf(s, p));
          if (p.y < low) [low, z] = [p.y, p.z];
        }
        if (!Number.isFinite(low)) return;
        // Whichever end the lowest point is nearer to does most of it.
        const from = holder.worldToLocal(b.bone.getWorldPosition(new THREE.Vector3())).z;
        const to = holder.worldToLocal(new THREE.Vector3().copy(b.end).applyMatrix4(b.bone.matrixWorld)).z;
        const u = k ? clamp((z - from) / (to - from || 1)) : 1;
        b.pad[how] = Math.max(0, b.pad[how] - low * 0.6 * u);
        if (k) rig.tail[k - 1].pad[how] = Math.max(0, rig.tail[k - 1].pad[how] - low * 0.6 * (1 - u));
      });
      back();
    }
    // Its own clip goes on while it sits: the room it needs is left from the start, or it would be lifted off its paws.
    for (let i = 0; parts.sway && i < 12; i++) {
      const lows = [0, 0.17, 0.33, 0.5, 0.67, 0.83].map((u) => lowest(how, false, u));
      const rear = Math.min(...lows.map((l) => l.rear)) < -0.004 * rig.hip;
      const front = how === "lie" && Math.min(...lows.map((l) => l.front)) < -0.004 * rig.hip;
      if (!rear && !front) break;
      if (rear) rig.settled[how === "sit" ? "sit" : "lean"] = Math.max(0, rig.settled[how === "sit" ? "sit" : "lean"] - 0.019);
      if (front) rig.settled.lie -= most * 0.015;
      lowest(how);
    }
    lowest(how, true);
  }
}

/** The two bones over the hock, seen from the side: where the knee goes for a hock at `to`; the two ways it can fold. */
function kneesFor(hip: THREE.Vector3, to: THREE.Vector3, a: number, b: number): THREE.Vector3[] {
  const d = clamp(Math.hypot(to.y - hip.y, to.z - hip.z), Math.abs(a - b) * 1.001 + 1e-6, (a + b) * 0.999);
  const way = Math.atan2(to.y - hip.y, to.z - hip.z);
  const open = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  return [way + open, way - open].map((t) => new THREE.Vector3(hip.x, hip.y + Math.sin(t) * a, hip.z + Math.cos(t) * a));
}

/** Which side of the line from the hip to the hock the knee is on: it never changes, or the leg would jump across it. */
const sideOf = (hip: THREE.Vector3, knee: THREE.Vector3, hock: THREE.Vector3) => Math.sign((hock.z - hip.z) * (knee.y - hip.y) - (hock.y - hip.y) * (knee.z - hip.z)) || 1;

/** The joints of a hind leg as the body holds them now, and how long its two upper bones are. */
function hindOf(leg: LegRig, holder: THREE.Object3D) {
  const at = (b: THREE.Object3D) => holder.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const hip = at(leg.bones[0]);
  const knee = at(leg.bones[1]);
  const hock = at(leg.bones[2]);
  return { hip, knee, hock, a: Math.hypot(knee.y - hip.y, knee.z - hip.z), b: Math.hypot(hock.y - knee.y, hock.z - knee.z) };
}

const turnTo = (from: THREE.Vector3, to: THREE.Vector3, was: number) => {
  const t = Math.atan2(to.y - from.y, to.z - from.z) - was;
  return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
};

/** How far ahead of the hip a solid leg's hock goes so that its bones, and the haunch on them, turn least from the body; at `most` so many lengths of the leg. */
function easiest(leg: LegRig, holder: THREE.Object3D, most: number): number {
  const { hip, knee, hock, a, b } = hindOf(leg, holder);
  const thigh = Math.atan2(knee.y - hip.y, knee.z - hip.z);
  const shin = Math.atan2(hock.y - knee.y, hock.z - knee.z);
  const side = sideOf(hip, knee, hock);
  const y = leg.rest.y + leg.over.y;
  let best = 0;
  let least = Infinity;
  for (let i = -60; i <= 60 * most; i++) {
    const to = new THREE.Vector3(hip.x, y, hip.z + (i / 60) * (a + b));
    const d = Math.hypot(to.y - hip.y, to.z - hip.z);
    if (d < Math.abs(a - b) * 1.03 || d > (a + b) * 0.99) continue;
    for (const k of kneesFor(hip, to, a, b)) {
      if (sideOf(hip, k, to) !== side) continue;
      const cost = turnTo(k, to, shin) ** 2 + 0.4 * turnTo(hip, k, thigh) ** 2;
      if (cost < least) {
        least = cost;
        best = to.z - hip.z;
      }
    }
  }
  return best;
}

const AX = new THREE.Vector3();
const PQ = new THREE.Quaternion();
const RQ = new THREE.Quaternion();
const P = new THREE.Vector3();
const T = new THREE.Vector3();
const A = new THREE.Vector3();
const B = new THREE.Vector3();

/** Turns the chain in the plane across `axis` (world) until its foot is at `target` (world). */
function reach(leg: LegRig, target: THREE.Vector3, axis: THREE.Vector3) {
  const end = leg.bones[leg.bones.length - 1];
  for (let pass = 0; pass < 10; pass++) {
    for (let j = leg.bones.length - 1; j >= 0; j--) {
      const bone = leg.bones[j];
      bone.updateMatrixWorld(true);
      bone.getWorldPosition(P);
      T.copy(leg.tipLocal).applyMatrix4(end.matrixWorld);
      A.copy(T).sub(P).projectOnPlane(axis);
      B.copy(target).sub(P).projectOnPlane(axis);
      if (A.lengthSq() < 1e-12 || B.lengthSq() < 1e-12) continue;
      let angle = A.angleTo(B);
      if (AX.crossVectors(A, B).dot(axis) < 0) angle = -angle;
      if (Math.abs(angle) < 1e-5) continue;
      bone.parent!.getWorldQuaternion(PQ).invert();
      AX.copy(axis).applyQuaternion(PQ).normalize();
      bone.quaternion.premultiply(RQ.setFromAxisAngle(AX, angle * 0.8));
    }
  }
  end.updateMatrixWorld(true);
}

/** How much of the tip of the hips the back takes away before the chest: 0 a plank, 1 the chest stays level. */
const CURVE = 0.3;
/** How much of the way up the rump goes half way from sitting to lying. */
const RISE = 0.8;

export type LegsPose = {
  /** Speed in metres a second and where in its steps (0..1 a cycle, counted along the path). */
  speed: number;
  phase: number;
  sit: number;
  lie: number;
  /** Seconds, for breathing. */
  time: number;
  /** Radians the whole body is tipped (nose down positive): the paws turn back by as much to lie flat. */
  pitch?: number;
};

/** How far a cycle of steps takes it at a speed (metres), for counting the phase along a path. */
export function cycleLength(rig: LegsRig, scale: number, speed: number): number {
  const L = rig.hip * scale;
  if (rig.legs.length === 2) return birdStrideOf(speed / Math.max(1e-3, L * 2.6), 1) * L * 2.6;
  return strideOf(speed / Math.max(1e-3, L), rig.spec.long ?? 1) * L;
}

/**
 * The body's lift and tip for a pose, in the holder's space (before the legs are set): sitting tips the body
 * back over its hind feet, lying lowers it, walking bobs it.
 */
export function bodyFor(rig: LegsRig, p: LegsPose): { down: number; pitch: number; pivotY: number; pivotZ: number } {
  const L = rig.hip;
  const moving = smoother(clamp(p.speed / 0.05));
  const still = 1 - moving;
  const sit = p.sit * still;
  const lie = p.lie * still;
  const bob = rig.legs.length === 4 ? Math.cos(4 * Math.PI * p.phase) * 0.012 * L * moving : Math.abs(Math.sin(2 * Math.PI * p.phase)) * 0.02 * L * moving;
  // With its belly or its rump on the ground it only breathes upwards.
  const breath = (Math.sin(p.time * 2.2) - sit - lie) * 0.004 * L * still;
  // Sitting or lying, the body turns round the shoulders: they stay, the front legs keep their way, the rump goes down.
  const frontZ = Math.max(...rig.legs.map((g) => g.rest.z));
  // From sitting to lying a solid leg's hock goes from ahead of the hip to behind it: the rump gets up to let it by.
  const low = rig.legs.some((g) => g.solid && g.spec.leg[0] === "H") ? 1 - RISE * 4 * sit * lie : 1;
  return { down: lie * rig.settled.lie * low - bob + breath, pitch: (-sit * rig.settled.sit - lie * rig.settled.lean) * low, pivotY: L, pivotZ: frontZ };
}

/** The middle of its shoulders, in the holder's space. */
function shouldersOf(rig: LegsRig, holder: THREE.Object3D): THREE.Vector3 {
  const fronts = rig.legs.filter((g) => g.spec.leg[0] === "F");
  const c = new THREE.Vector3();
  for (const g of fronts) c.add(holder.worldToLocal(g.bones[0].getWorldPosition(new THREE.Vector3())));
  return c.multiplyScalar(1 / Math.max(1, fronts.length));
}

/** Tips and lowers the body for a pose, its back in a curve and its shoulders where they were. */
export function settleBody(rig: LegsRig, holder: THREE.Object3D, tilt: THREE.Object3D, p: LegsPose, extra = 0): { down: number; pitch: number } {
  const body = bodyFor(rig, p);
  const pitch = body.pitch + extra;
  const { pivotY: py, pivotZ: pz } = body;
  tilt.rotation.x = pitch;
  tilt.position.set(0, py - (py * Math.cos(pitch) - pz * Math.sin(pitch)) - body.down, pz - (py * Math.sin(pitch) + pz * Math.cos(pitch)));
  holder.updateMatrixWorld(true);
  if (!rig.spine.length || Math.abs(body.pitch) < 1e-4) return { down: body.down, pitch };
  const was = shouldersOf(rig, holder);
  const axis = new THREE.Vector3(1, 0, 0).transformDirection(holder.matrixWorld);
  for (const b of rig.spine) swing(b, axis, (-body.pitch * CURVE) / rig.spine.length);
  const now = shouldersOf(rig, holder);
  tilt.position.y += was.y - now.y;
  tilt.position.z += was.z - now.z;
  holder.updateMatrixWorld(true);
  return { down: body.down, pitch };
}

/** Turns a bone by `angle` round a world axis. */
function swing(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  bone.parent!.getWorldQuaternion(PQ).invert();
  AX.copy(axis).applyQuaternion(PQ).normalize();
  bone.quaternion.premultiply(RQ.setFromAxisAngle(AX, angle));
  bone.updateMatrixWorld(true);
}

/** Turns a bone, seen from the side, until `point` (its own space) is towards `target` (holder's space); `by` 0..1 of the way. */
function aim(bone: THREE.Object3D, point: THREE.Vector3, target: THREE.Vector3, holder: THREE.Object3D, axis: THREE.Vector3, by: number) {
  bone.getWorldPosition(P);
  A.copy(point).applyMatrix4(bone.matrixWorld).sub(P).projectOnPlane(axis);
  holder.localToWorld(B.copy(target)).sub(P).projectOnPlane(axis);
  if (A.lengthSq() < 1e-12 || B.lengthSq() < 1e-12) return;
  let angle = A.angleTo(B);
  if (AX.crossVectors(A, B).dot(axis) < 0) angle = -angle;
  swing(bone, axis, angle * by);
}

/** The tail along the ground behind, each bone from where the last one ends: never into it, however the body tips. */
export function layTail(rig: LegsRig, holder: THREE.Object3D, p: LegsPose) {
  const k = clamp(p.sit + p.lie) * (1 - smoother(clamp(p.speed / 0.05)));
  if (k <= 1e-3 || !rig.tail.length) return;
  const axis = new THREE.Vector3(1, 0, 0).transformDirection(holder.matrixWorld);
  const from = new THREE.Vector3();
  const end = new THREE.Vector3();
  for (const { bone, end: point, pad: pads } of rig.tail) {
    const pad = (pads.sit * p.sit + pads.lie * p.lie) / (p.sit + p.lie);
    const spot = (out: THREE.Vector3) => holder.worldToLocal(out.copy(point).applyMatrix4(bone.matrixWorld));
    holder.worldToLocal(bone.getWorldPosition(from));
    spot(end);
    const long = Math.hypot(end.y - from.y, end.z - from.z);
    const lay = (y: number) => {
      const rise = clamp((y - from.y) / Math.max(1e-6, long), -0.92, 0.92) * long;
      return end.set(from.x, from.y + rise, from.z - Math.sqrt(Math.max(0, long * long - rise * rise)));
    };
    aim(bone, point, lay(pad), holder, axis, smoother(k));
    // Half way down it may still point into the ground: it goes no lower than what it will rest at by then.
    const floor = pad * smoother(k);
    if (spot(end).y < floor) aim(bone, point, lay(floor), holder, axis, 1);
  }
}

/**
 * Where a hind leg goes `k` of the way down (0 standing, 1 folded): its foot slides under the body on the ground and
 * lies down on it, unless foot and paw are one piece; the hock follows the foot.
 */
function foldPlan(leg: LegRig, holder: THREE.Object3D, sit: number, lie: number) {
  const k = clamp(sit + lie);
  const ahead = (leg.ahead.sit * sit + leg.ahead.lie * lie) / (sit + lie);
  const { hip, knee, hock: held, a, b } = hindOf(leg, holder);
  const over = { y: leg.over.y, z: leg.over.z };
  let toeZ = hip.z + ahead - leg.over.z;
  if (!leg.solid) {
    const c = Math.hypot(over.y, over.z);
    // The hock goes as near under the hip as the two bones over it can fold.
    const rise = hip.y - leg.pad;
    const near = Math.abs(a - b) * 1.04 + 0.02 * (a + b);
    const drop = clamp((leg.pad - leg.rest.y) / Math.max(1e-6, c), -0.95, 0.95) * c;
    const flat = Math.sqrt(Math.max(0, c * c - drop * drop));
    toeZ = hip.z - Math.sqrt(Math.max(0, near * near - rise * rise)) + flat;
    // Backwards from over the foot to behind it, never round by the front.
    const up = Math.atan2(over.y, over.z);
    const turn = lerp(up, Math.PI - Math.atan2(drop, flat), k);
    over.y = Math.sin(turn) * c;
    over.z = Math.cos(turn) * c;
  }
  const toe = new THREE.Vector3(hip.x, leg.rest.y, lerp(leg.rest.z, toeZ, k));
  const hock = new THREE.Vector3(hip.x, toe.y + over.y, toe.z + over.z);
  // Two bones of unequal length can't fold onto the hip: the foot stays as far behind as they need.
  const tight = Math.abs(a - b) * 1.03;
  const apart = Math.sqrt(Math.max(0, tight * tight - (hock.y - hip.y) ** 2));
  if (!leg.solid && hock.z > hip.z - apart) {
    toe.z -= hock.z - (hip.z - apart);
    hock.z = hip.z - apart;
  }
  return { hip, a, b, toe, hock, side: sideOf(hip, knee, held) };
}

/** Sets a hind leg as `foldPlan` says, its knee on the side it stands on. */
function foldHind(leg: LegRig, holder: THREE.Object3D, axis: THREE.Vector3, { hip, a, b, toe, hock, side }: ReturnType<typeof foldPlan>) {
  const [thigh, shin, foot] = leg.bones;
  const end = leg.bones[leg.bones.length - 1];
  const [one, two] = kneesFor(hip, hock, a, b);
  const first = sideOf(hip, one, hock) === side;
  const own = (bone: THREE.Object3D, child: THREE.Object3D) => bone.worldToLocal(child.getWorldPosition(new THREE.Vector3()));
  aim(thigh, own(thigh, shin), first ? one : two, holder, axis, 1);
  aim(shin, own(shin, foot), hock, holder, axis, 1);
  aim(foot, foot.worldToLocal(new THREE.Vector3().copy(leg.tipLocal).applyMatrix4(end.matrixWorld)), toe, holder, axis, 1);
}

/** A front leg lying, its foot at `foot`: the elbow on the side it stands on, the rest in a line from it to the paw. */
function foldFront(leg: LegRig, holder: THREE.Object3D, axis: THREE.Vector3, foot: THREE.Vector3) {
  const { shoulder, elbow, tip, a, b } = frontOf(leg, holder);
  const [one, two] = kneesFor(shoulder, foot, a, b);
  const own = (bone: THREE.Object3D, child: THREE.Object3D) => bone.worldToLocal(child.getWorldPosition(new THREE.Vector3()));
  aim(leg.bones[0], own(leg.bones[0], leg.bones[1]), sideOf(shoulder, one, foot) === sideOf(shoulder, elbow, tip) ? one : two, holder, axis, 1);
  leg.bones.slice(1).forEach((bone, i) => {
    const next = leg.bones[i + 2];
    aim(bone, next ? own(bone, next) : leg.tipLocal, foot, holder, axis, 1);
  });
}

/** The joints of a front leg as the body holds them now: the upper bone, and from the elbow to the foot in a line. */
function frontOf(leg: LegRig, holder: THREE.Object3D) {
  const at = (b: THREE.Object3D) => holder.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const tip = holder.worldToLocal(new THREE.Vector3().copy(leg.tipLocal).applyMatrix4(leg.bones[leg.bones.length - 1].matrixWorld));
  const [shoulder, elbow, ...rest] = [...leg.bones.map(at), tip];
  const long = (p: THREE.Vector3, q: THREE.Vector3) => Math.hypot(p.y - q.y, p.z - q.z);
  let b = 0;
  [elbow, ...rest].reduce((p, q) => {
    b += long(p, q);
    return q;
  });
  return { shoulder, elbow, tip, a: long(shoulder, elbow), b };
}

/** Puts the paw where its leg ends, flat on the ground as it stands. */
function flatPaw(leg: LegRig, holder: THREE.Object3D, by: number) {
  if (leg.ik || leg.tip === leg.bones[leg.bones.length - 1] || by <= 1e-3) return;
  const want = holder.getWorldQuaternion(new THREE.Quaternion()).multiply(leg.pawRest);
  want.premultiply(leg.tip.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
  leg.tip.quaternion.slerp(want, by);
  leg.tip.updateMatrixWorld(true);
}

/**
 * Puts each foot where the steps say, in the holder's space, and turns the legs to reach it. With `tilt`, what its own
 * clip moved into the ground while it sits or lies comes back up.
 */
export function poseLegs(rig: LegsRig, holder: THREE.Object3D, p: LegsPose, tilt?: THREE.Object3D) {
  const down = clamp(p.sit + p.lie) * (1 - smoother(clamp(p.speed / 0.05)));
  if (!tilt || down <= 1e-3 || !rig.touch.length) return setLegs(rig, holder, p);
  const moved = [...new Set(rig.legs.flatMap((g) => [...g.bones, g.tip, ...(g.ik ? [g.ik] : [])]))].map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));
  let pitch = p.pitch ?? 0;
  let risen = 0;
  // What touches behind comes up round the shoulders, so the front paws stay down; what touches ahead, the whole body.
  for (let pass = 0; pass < 3; pass++) {
    setLegs(rig, holder, { ...p, pitch });
    let low = 0;
    let rear = true;
    for (const s of rig.touch) {
      const y = holder.worldToLocal(pointOf(s, P)).y;
      if (y < low) [low, rear] = [y, !!s.rear];
    }
    if (low > -0.002 * rig.hip || pass === 2) return;
    const up = Math.min(-low, 0.15 * rig.hip - risen);
    if (up <= 0) return;
    risen += up;
    const turn = rear ? up / Math.max(1e-6, rig.base) : 0;
    const { y, z } = shouldersOf(rig, holder);
    const dy = tilt.position.y - y;
    const dz = tilt.position.z - z;
    tilt.rotation.x += turn;
    pitch += turn;
    tilt.position.y = y + dy * Math.cos(turn) - dz * Math.sin(turn) + (rear ? 0 : up);
    tilt.position.z = z + dy * Math.sin(turn) + dz * Math.cos(turn);
    for (const m of moved) {
      m.o.position.copy(m.p);
      m.o.quaternion.copy(m.q);
    }
    holder.updateMatrixWorld(true);
  }
}

function setLegs(rig: LegsRig, holder: THREE.Object3D, p: LegsPose) {
  const L = rig.hip;
  const moving = smoother(clamp(p.speed / 0.05));
  const still = 1 - moving;
  const sit = p.sit * still;
  const lie = p.lie * still;
  holder.updateMatrixWorld(true);
  const axis = new THREE.Vector3(1, 0, 0).transformDirection(holder.matrixWorld);
  const two = rig.legs.length === 2;
  const g = two ? null : gaitAt(p.speed / Math.max(1e-3, L * holder.scale.x), rig.spec.long ?? 1);
  for (const leg of rig.legs) {
    const target = leg.rest.clone();
    const folds = !two && leg.spec.leg[0] === "H" && leg.bones.length >= 3 && sit + lie > 0;
    const plan = folds ? foldPlan(leg, holder, sit, lie) : null;
    // As the body holds it, before anything turns it: it folds from here.
    const held = leg.bones.map((b) => b.quaternion.clone());
    if (two) {
      // A bird: on the ground the foot stays while the body goes over it.
      const bird = L * 2.6;
      const half = halfStep(p.speed / Math.max(1e-3, bird * holder.scale.x), 1) * bird;
      const u = (((p.phase + (leg.spec.leg[1] === "L" ? 0 : 0.5)) % 1) + 1) % 1;
      if (u < DUTY) target.z += half * (1 - (2 * u) / DUTY) * moving;
      else {
        const v = (u - DUTY) / (1 - DUTY);
        target.z += lerp(-half, half, smoother(v)) * moving;
        target.y += Math.sin(Math.PI * v) * 0.12 * L * moving;
      }
    } else {
      const step = toeAt((((p.phase - g!.offset[leg.spec.leg] + 1) % 1) + 1) % 1, g!);
      target.z += step.z * L * moving;
      target.y += step.y * L * moving;
      if (leg.spec.leg[0] === "F") target.z += lie * frontReach(leg, holder, target);
      else if (plan) target.z = plan.toe.z;
    }
    const world = holder.localToWorld(target.clone());
    if (leg.ik) {
      const w = holder.localToWorld(target.clone().add(leg.ikFromTip));
      leg.ik.parent!.worldToLocal(w);
      leg.ik.position.copy(w);
      // The paw hangs from it: turned back as much as the body is tipped, it stays flat on the ground.
      if (p.pitch) {
        leg.ik.parent!.getWorldQuaternion(PQ).invert();
        AX.copy(axis).applyQuaternion(PQ).normalize();
        leg.ik.quaternion.premultiply(RQ.setFromAxisAngle(AX, -p.pitch));
      }
      leg.ik.updateMatrixWorld(true);
    }
    reach(leg, world, axis);
    const front = !two && leg.spec.leg[0] === "F" && lie > 0;
    if (plan || front) {
      const reached = leg.bones.map((b) => b.quaternion.clone());
      leg.bones.forEach((b, i) => b.quaternion.copy(held[i]));
      leg.bones[0].updateMatrixWorld(true);
      if (plan) foldHind(leg, holder, axis, plan);
      else foldFront(leg, holder, axis, target);
      const down = plan ? sit + lie : lie;
      // A hind leg, from how the body holds it and not from the reach, which may have bent the knee the other way.
      const start = plan ? clamp(down / 0.03) : 0;
      const by = smoother(clamp(down / 0.12));
      leg.bones.forEach((b, i) => b.quaternion.copy(reached[i].slerp(held[i], start).slerp(b.quaternion, by)));
      leg.bones[0].updateMatrixWorld(true);
    }
    if (!two) flatPaw(leg, holder, still);
  }
}

/** How far ahead a front foot goes lying down: the elbow on the ground behind the shoulder, the forearm along it. */
function frontReach(leg: LegRig, holder: THREE.Object3D, target: THREE.Vector3): number {
  const { shoulder, a, b } = frontOf(leg, holder);
  const rise = clamp((shoulder.y - leg.pad) / Math.max(1e-6, a), -1, 1) * a;
  const down = clamp((shoulder.y - rise - leg.rest.y) / Math.max(1e-6, b), -1, 1) * b;
  return shoulder.z - Math.sqrt(Math.max(0, a * a - rise * rise)) + Math.sqrt(Math.max(0, b * b - down * down)) * 0.98 - target.z;
}
