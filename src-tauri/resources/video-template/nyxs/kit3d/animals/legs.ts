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
  /** How far down the body sits when sitting, and how far the hind feet come forward, in hip heights. */
  sit?: { pitch: number; down: number; hindForward: number };
  /** How far down it lies, in hip heights. */
  lie?: { down: number };
  /** Bones that bend the back when sitting or lying (the front of the body stays up). */
  spine?: readonly string[];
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
};

export type LegsRig = { legs: LegRig[]; spec: LegsSpec; /** Height of the hips at rest, in the holder's space. */ hip: number; /** Length of the body, front feet to hind feet. */ base: number };

/** Finds the legs' bones and remembers where the feet rest. Call with the model in its rest pose. */
export function buildLegs(holder: THREE.Object3D, spec: LegsSpec): LegsRig | null {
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
    legs.push({ spec: l, bones: bones as THREE.Object3D[], tip, tipLocal, ik, ikFromTip, rest });
  }
  const hips = legs.map((g) => holder.worldToLocal(g.bones[0].getWorldPosition(w).clone()).y);
  const fronts = legs.filter((g) => g.spec.leg[0] === "F").map((g) => g.rest.z);
  const hinds = legs.filter((g) => g.spec.leg[0] === "H").map((g) => g.rest.z);
  const base = fronts.length && hinds.length ? Math.max(...fronts) - Math.min(...hinds) : 0;
  return { legs, spec, hip: Math.max(1e-3, Math.max(...hips) - Math.min(...legs.map((g) => g.rest.y))), base };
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

/** Sitting: the body tips back round the front feet until the rump is down, and the hind feet come a little forward. */
const SIT = { pitch: 0.6, down: 0.02, hindForward: 0.02 };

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
  const s = rig.spec.sit ?? SIT;
  const bob = rig.legs.length === 4 ? Math.cos(4 * Math.PI * p.phase) * 0.012 * L * moving : Math.abs(Math.sin(2 * Math.PI * p.phase)) * 0.02 * L * moving;
  const breath = Math.sin(p.time * 2.2) * 0.004 * L * still;
  // Sitting, the body turns round the shoulders: they stay, the front legs stay straight, the rump goes down.
  const frontZ = Math.max(...rig.legs.map((g) => g.rest.z));
  return { down: sit * s.down * L + lie * (rig.spec.lie?.down ?? 0.55) * L - bob + breath, pitch: -sit * s.pitch, pivotY: L, pivotZ: frontZ };
}

/** Puts each foot where the steps say, in the holder's space, and turns the legs to reach it. */
export function poseLegs(rig: LegsRig, holder: THREE.Object3D, p: LegsPose) {
  const L = rig.hip;
  const moving = smoother(clamp(p.speed / 0.05));
  const still = 1 - moving;
  const sit = p.sit * still;
  const lie = p.lie * still;
  const s = rig.spec.sit ?? SIT;
  holder.updateMatrixWorld(true);
  const axis = new THREE.Vector3(1, 0, 0).transformDirection(holder.matrixWorld);
  const two = rig.legs.length === 2;
  const g = two ? null : gaitAt(p.speed / Math.max(1e-3, L * holder.scale.x), rig.spec.long ?? 1);
  for (const leg of rig.legs) {
    const target = leg.rest.clone();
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
      // Sitting, the hind feet come under and just ahead of the hips, wherever the hips went.
      if (leg.spec.leg[0] === "H" && sit > 0) {
        const hipNow = holder.worldToLocal(leg.bones[0].getWorldPosition(new THREE.Vector3()));
        target.z = lerp(target.z, hipNow.z + s.hindForward * L, sit);
      }
      // Lying, the front legs reach ahead and the hind ones fold under.
      target.z += lie * L * (leg.spec.leg[0] === "F" ? 0.45 : 0.2);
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
  }
}
