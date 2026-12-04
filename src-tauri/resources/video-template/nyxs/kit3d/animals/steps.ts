// How a bird walks or hops: plain numbers, so the feet can be checked without drawing it.
import { clamp, lerp, type Vec3 } from "../math";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Lengths of a bird one hop takes it, and the share of it on the ground. */
export const HOP = 0.5;
export const HOP_GROUND = 0.42;
/** Share of a step a foot is on the ground. */
export const DUTY = 0.62;
/** How far a foot goes ahead of the hip, and as much behind, in lengths of the bird. */
export const halfStep = (pace: number, legs: number) => legs * lerp(0.05, 0.11, clamp(pace / 1.6));
/** Lengths of the bird a whole cycle of two steps takes it: as far as a foot goes back while it's down. */
export const strideOf = (pace: number, legs: number) => (2 * halfStep(pace, legs)) / DUTY;

/**
 * How a leg turns for its foot to be `ahead` of where it stands and `lift` over it, with the pelvis at
 * `pelvisY` and turned `pitch`. Hip and knee follow, as a bird's do; its toes stay flat.
 */
export function legTurns(joints: Map<string, Vec3>, s: "L" | "R", pelvisY: number, pitch: number, ahead: number, lift: number): [number, number, number] {
  const P = (n: string) => ({ y: joints.get(n)![1], z: joints.get(n)![2] });
  const angle = (v: { y: number; z: number }) => Math.atan2(v.z, v.y);
  const pelvis = P("pelvis");
  const [hip, knee, foot] = [P(`leg0${s}`), P(`leg1${s}`), P(`leg2${s}`)];
  const fromPelvis = { y: hip.y - pelvis.y, z: hip.z - pelvis.z };
  const at = { y: pelvisY + fromPelvis.y * Math.cos(pitch) - fromPelvis.z * Math.sin(pitch), z: pelvis.z + fromPelvis.y * Math.sin(pitch) + fromPelvis.z * Math.cos(pitch) };
  const l1 = Math.hypot(knee.y - hip.y, knee.z - hip.z);
  const l2 = Math.hypot(foot.y - knee.y, foot.z - knee.z);
  let d = { y: foot.y + lift - at.y, z: foot.z + ahead - at.z };
  const far = clamp(Math.hypot(d.y, d.z), Math.abs(l1 - l2) + 0.002, l1 + l2 - 0.002);
  const dir = angle(d);
  d = { y: Math.cos(dir) * far, z: Math.sin(dir) * far };
  const inside = Math.acos(clamp((l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), -1, 1));
  const restKnee = angle({ y: knee.y - hip.y, z: knee.z - hip.z });
  const side = Math.sign(wrap(restKnee - angle({ y: foot.y - hip.y, z: foot.z - hip.z }))) || 1;
  const k = { y: at.y + Math.cos(dir + side * inside) * l1, z: at.z + Math.sin(dir + side * inside) * l1 };
  const r1 = wrap(angle({ y: k.y - at.y, z: k.z - at.z }) - restKnee);
  const r2 = wrap(angle({ y: at.y + d.y - k.y, z: at.z + d.z - k.z }) - angle({ y: foot.y - knee.y, z: foot.z - knee.z }));
  return [r1 - pitch, r2 - r1, -r2];
}
