import * as THREE from "three";

/**
 * Grasping any 3D object the way grasp planners do (GraspIt!, Unity's Auto Hand, Meta's grab surfaces):
 * the object says where it is taken (a grab surface), the hand is put on that surface, and each finger
 * takes the pose that rests on the object's distance field without going in (searched, as grasp
 * synthesis does, not closed in place). No object needs a hand pose of its own.
 *
 * Hand space is the one `Hand` in Figure.tsx draws in: the palm's middle at the origin, fingers towards
 * -y, the palm facing -z, the thumb on the -k x side.
 */

/** Solid parts of an object, in its own space. */
export type Solid =
  | { kind: "capsule"; a: THREE.Vector3; b: THREE.Vector3; r: number }
  | { kind: "cylinder"; a: THREE.Vector3; b: THREE.Vector3; r: number; round?: number }
  | { kind: "box"; at: THREE.Vector3; half: THREE.Vector3; round?: number };

/**
 * Where an object is taken, in its own space.
 *
 * "bar": something round the fingers close on, from `thumb` (the end the thumb goes to) to `other`, of
 * radius `r`. A thin one (a handle, a strap) sits in the hook of the fingers; a thick one (a glass, a
 * bottle, a can) sits against the palm with the fingers wrapped round it. `palm` is the way the palm faces.
 *
 * "flat": something that lies on the palm (a phone, a book): `rest` is the middle of the face the palm
 * holds, `palm` the way the palm faces (into the object), `thumb` the way the thumb points along it,
 * `across` its half width towards the fingertips and `deep` its thickness. Its near edge sits just past
 * the root of the thumb, which comes over it onto the front face.
 */
export type GrabSurface =
  | {
      kind: "bar";
      thumb: THREE.Vector3;
      other: THREE.Vector3;
      r: number;
      palm: THREE.Vector3;
      /**
       * A bar that is the same both ways (a briefcase's): the left hand takes it with the thumb at the other
       * end, so both hands hold it alike once the object is turned round for the left side.
       */
      either?: boolean;
    }
  | {
      kind: "flat";
      rest: THREE.Vector3;
      palm: THREE.Vector3;
      thumb: THREE.Vector3;
      across: number;
      deep: number;
      /** False for something too thick to reach round (a box's side): the thumb rests on the same face. */
      thumbOver?: boolean;
    };

export type Graspable = { solids: Solid[]; grab: GrabSurface };

/** Something taken with both hands: one grab surface for each, on the same solids. */
export type TwoHanded = { L: Graspable; R: Graspable };

export function distanceTo(solids: Solid[], p: THREE.Vector3): number {
  let d = Infinity;
  for (const s of solids) d = Math.min(d, solidDistance(s, p));
  return d;
}

function segmentDistance(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

function solidDistance(s: Solid, p: THREE.Vector3): number {
  if (s.kind === "capsule") return segmentDistance(p, s.a, s.b) - s.r;
  if (s.kind === "cylinder") {
    const round = s.round ?? 0;
    const axis = s.b.clone().sub(s.a);
    const h = axis.length() / 2;
    axis.normalize();
    const mid = s.a.clone().add(s.b).multiplyScalar(0.5);
    const v = p.clone().sub(mid);
    const along = v.dot(axis);
    const radial = v.addScaledVector(axis, -along).length();
    const dx = radial - (s.r - round);
    const dy = Math.abs(along) - (h - round);
    return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - round;
  }
  const round = s.round ?? 0;
  const q = p.clone().sub(s.at);
  const dx = Math.abs(q.x) - (s.half.x - round);
  const dy = Math.abs(q.y) - (s.half.y - round);
  const dz = Math.abs(q.z) - (s.half.z - round);
  return Math.min(Math.max(dx, dy, dz), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) - round;
}

// ---------------------------------------------------------------- the hand's bones (as Figure.tsx draws them)

/** A finger or the thumb: its phalanges' lengths and the radius at each knuckle, from the base out. */
export type Digit = { lens: readonly number[]; radii: readonly number[] };

/**
 * The four fingers as a hand has them: the middle one longest, the little one much shorter and thinner,
 * the knuckles on an arc (the middle one lowest). Index, middle, ring, little.
 */
const FINGER_SHAPES = [
  { len: 0.97, r: 1.0, y: -1.2 },
  { len: 1.06, r: 1.02, y: -2.6 },
  { len: 0.98, r: 0.97, y: -1.6 },
  { len: 0.8, r: 0.87, y: 1.4 },
] as const;
const FINGER_LENS = [17, 12, 10];
const FINGER_RADII = [4.9, 4.45, 4.0];
export const FINGERS: Digit[] = FINGER_SHAPES.map((f) => ({ lens: FINGER_LENS.map((l) => l * f.len), radii: FINGER_RADII.map((r) => r * f.r) }));
export const THUMB: Digit = { lens: [14, 11.5], radii: [5.7, 5.2] };
/** Knuckle x of each finger at rest, from the index side: the index is at `-k * 1.5 * FINGER_STEP`. */
export const FINGER_STEP = 11.6;
/** Finger slots in the order `Hand` draws them; the index is the one at `-1.5 * k`. */
export const FINGER_SLOTS = [-1.5, -0.5, 0.5, 1.5] as const;
export const KNUCKLE_Y = -18;
export const KNUCKLE_Z = -3.5;
const FINGER_MAX = [1.55, 1.85, 1.35];

export type Bone = { a: THREE.Vector3; b: THREE.Vector3; r: number };

/** Which finger slot `u` of hand `k` is: 0 index .. 3 little. */
export const fingerId = (u: number, k: number) => Math.round(u * k + 1.5);

/** Finger slot `u` (-1.5 .. 1.5) of hand `k`: where its knuckle is and how it fans out (`spread` 0..1). */
export function fingerBase(u: number, k: number, spread = 0) {
  const f = FINGER_SHAPES[fingerId(u, k)];
  return {
    at: new THREE.Vector3(u * FINGER_STEP * (1 + spread * 0.15), KNUCKLE_Y + f.y, KNUCKLE_Z),
    turn: new THREE.Euler(0.04, 0, u * (0.03 + spread * 0.06)),
  };
}

/** Each phalanx's frame, from the digit's base, at its joint angles: the bones lie along -y of each one. */
export function digitFrames(d: Digit, angles: readonly number[]): THREE.Matrix4[] {
  const m = new THREE.Matrix4();
  return d.lens.map((len, i) => {
    if (i) m.multiply(new THREE.Matrix4().makeTranslation(0, -d.lens[i - 1], 0));
    m.multiply(new THREE.Matrix4().makeRotationX(angles[i]));
    return m.clone();
  });
}

function bonesOf(d: Digit, base: THREE.Matrix4, angles: readonly number[]): Bone[] {
  return digitFrames(d, angles).map((f, i) => {
    const m = base.clone().multiply(f);
    return { a: new THREE.Vector3().applyMatrix4(m), b: new THREE.Vector3(0, -d.lens[i], 0).applyMatrix4(m), r: d.radii[i] };
  });
}

export function fingerBones(u: number, k: number, angles: readonly number[]): Bone[] {
  const base = fingerBase(u, k);
  return bonesOf(FINGERS[fingerId(u, k)], new THREE.Matrix4().compose(base.at, new THREE.Quaternion().setFromEuler(base.turn), new THREE.Vector3(1, 1, 1)), angles);
}

/** The thumb's base turn for opposition `c` (0 open .. 1.3 across the palm) and its two bends. */
export function thumbPose(k: number, c: number, tip = 0, lift = 0) {
  // At rest it leaves the side of the palm out and a little forward; opposing, it swings across the palm's
  // front towards the fingers and its pad turns to face them.
  return {
    at: new THREE.Vector3(k * -19, -1, -1.5),
    // `lift` raises it off the palm's plane towards the front (its second way at the base), to go round a
    // thick thing instead of through it.
    turn: new THREE.Euler(0.3 + c * 0.45 + lift, k * -(0.35 + c * 0.5), k * -(0.62 - c * 0.7)),
    bend: [0.12 + c * 0.4, 0.18 + c * 0.55 + tip],
  };
}

export function thumbBones(k: number, c: number, tip = 0, lift = 0): Bone[] {
  const t = thumbPose(k, c, tip, lift);
  return bonesOf(THUMB, new THREE.Matrix4().compose(t.at, new THREE.Quaternion().setFromEuler(t.turn), new THREE.Vector3(1, 1, 1)), t.bend);
}

/** How far a bone's skin is from the object (negative: inside it). */
function boneClearance(dist: (p: THREE.Vector3) => number, bone: Bone) {
  let d = Infinity;
  for (let i = 0; i <= 6; i++) d = Math.min(d, dist(bone.a.clone().lerp(bone.b, i / 6)));
  d = Math.min(d, dist(bone.b.clone().add(bone.b.clone().sub(bone.a).setLength(bone.r * 0.6))));
  return d - bone.r;
}

/** The skin a finger rests on the object with. */
const REST_GAP = 0.3;

/**
 * How good a pose of some bones is on the object: every bone wants to rest on it (the distal ones most),
 * none may go in, and with nothing to touch the hand closes a little. Lower is better.
 */
function gripEnergy(bones: Bone[], dist: (p: THREE.Vector3) => number, pull: readonly number[], curl: number, block?: Bone[]) {
  let e = -curl * 0.35;
  bones.forEach((b, i) => {
    const c = boneClearance(dist, b);
    e += c > REST_GAP ? pull[i] * Math.min(c - REST_GAP, 25) : 300 * (REST_GAP - c) ** 2;
    // Only the digit past its root can run into another finger: the roots sit side by side by design.
    if (block && i > 0) for (const o of block) {
      const d = bonesApart(b, o);
      if (d < 0.5) e += 300 * (0.5 - d) ** 2;
    }
  });
  return e;
}

/** Skin-to-skin distance of two bones. */
function bonesApart(p: Bone, q: Bone) {
  let d = Infinity;
  for (let i = 0; i <= 6; i++) d = Math.min(d, segmentDistanceTo(p.a.clone().lerp(p.b, i / 6), q.a, q.b));
  return d - p.r - q.r;
}
function segmentDistanceTo(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  return segmentDistance(p, a, b);
}

/** A coarse grid, then a finer one round its best cell. */
function search(ranges: readonly [number, number][], coarse: number, energy: (x: number[]) => number) {
  let best = { x: ranges.map(([lo]) => lo), e: Infinity };
  const walk = (lo: number[], hi: number[], step: number) => {
    const idx = lo.map(() => 0);
    const n = lo.map((l, i) => Math.floor((hi[i] - l) / step + 1e-6) + 1);
    for (;;) {
      const x = idx.map((j, i) => Math.min(hi[i], lo[i] + j * step));
      const e = energy(x);
      if (e < best.e) best = { x, e };
      let i = 0;
      while (i < idx.length && ++idx[i] >= n[i]) idx[i++] = 0;
      if (i === idx.length) break;
    }
  };
  walk(ranges.map(([lo]) => lo), ranges.map(([, hi]) => hi), coarse);
  const around = best.x;
  walk(
    around.map((x, i) => Math.max(ranges[i][0], x - coarse)),
    around.map((x, i) => Math.min(ranges[i][1], x + coarse)),
    coarse / 4,
  );
  return best;
}

/**
 * The pose of one finger on the object: the final shape a hand takes round it (as grasp synthesis does),
 * not a closing simulated in place, so a finger can be through a narrow handle with its tip on the cup.
 */
export function closeFinger(dist: (p: THREE.Vector3) => number, u: number, k: number, beside?: readonly number[]): number[] {
  const best = search(
    // The first knuckle can bend back a little (as it does under a big flat thing); the others can't.
    FINGER_MAX.map((m, i) => [i ? 0 : -0.3, m] as [number, number]),
    0.1,
    // A real finger can't bend its last joint alone (it follows the middle one by about two thirds), nor go
    // far from the finger beside it: each one pulls its neighbour along.
    (a) =>
      gripEnergy(fingerBones(u, k, a), dist, [0.4, 0.8, 1.2], a[0] + a[1] + a[2]) +
      2.5 * (a[2] - 0.7 * a[1]) ** 2 +
      (beside ? 3 * a.reduce((e, x, i) => e + (x - beside[i]) ** 2, 0) : 0),
  );
  return best.x;
}

/** The thumb opposes the fingers until it rests on the object, never through a finger. */
export type ThumbGrip = { c: number; tip: number; lift: number };

/**
 * `over`: for a flat thing, the plane (hand z) of its front face. The thumb's tip is pulled past it and
 * over the face (past its near edge), so it opposes the fingers from the other side instead of lying on
 * the palm's side or beside the object.
 */
export function closeThumb(dist: (p: THREE.Vector3) => number, k: number, fingers: Bone[] = [], over?: number): ThumbGrip {
  const best = search(
    // Below 0 the thumb opens away from the palm, as it must to sit on top of a thick handle.
    [
      [-0.45, 1.25],
      [-0.3, 0.8],
      [0, 1.1],
    ],
    0.1,
    ([c, tip, lift]) => {
      const bones = thumbBones(k, c, tip, lift);
      const end = bones[1].b;
      const across = over === undefined ? 0 : 1.5 * Math.max(0, end.z - (over - 2)) + 1.5 * Math.max(0, end.y - (FLAT_NEAR_EDGE - 6));
      return gripEnergy(bones, dist, [0.3, 1.2], c * 0.5 + tip * 0.3, fingers) + 0.4 * lift * lift + across;
    },
  );
  return { c: best.x[0], tip: best.x[1], lift: best.x[2] };
}

/** The palm's front face, in hand space (the palm is 9.5 deep each way). */
const PALM_FRONT = -9.5;
/** Where a flat thing's near edge lies on the palm: just past the thumb's root, so the thumb clears it. */
const FLAT_NEAR_EDGE = -12;

/**
 * Where a bar of radius `r` sits: a thin one in the crease under the knuckles (a hook), a thick one
 * against the palm with the fingers round it (a power grip, as a glass or a bottle is taken).
 */
export function hookPoint(r: number) {
  const thick = Math.min(1, Math.max(0, (r - 4) / 10));
  const hookY = KNUCKLE_Y - 6 - Math.max(0, r - 3.2) * 0.4;
  const hookZ = KNUCKLE_Z - FINGER_RADII[0] - r - 0.8;
  const palmZ = Math.min(hookZ, PALM_FRONT - r - 0.6);
  return new THREE.Vector3(0, hookY + (-12 - hookY) * thick, hookZ + (palmZ - hookZ) * thick);
}

/** Basis of the hand in the object's space: x along the thumb's way (on its side), z away from the palm. */
function handBasis(thumbWay: THREE.Vector3, palm: THREE.Vector3, k: number) {
  const ex = thumbWay.clone().normalize().multiplyScalar(-k);
  const ez = palm.clone().multiplyScalar(-1);
  ez.addScaledVector(ex, -ez.dot(ex)).normalize();
  const ey = new THREE.Vector3().crossVectors(ez, ex);
  return { ex, ey, ez };
}

/**
 * The hand's frame in the object's space for a grab surface. A bar lies along the hand's x with its thumb
 * end on the thumb's side, the palm facing `palm`; its middle goes under the index side when it is shorter
 * than the hand. A flat thing lies on the palm, its far edge a phalanx past the knuckles.
 */
export function handOnSurface(g: GrabSurface, k: number): THREE.Matrix4 {
  if (g.kind === "flat") {
    const { ex, ey, ez } = handBasis(g.thumb, g.palm, k);
    // Its near edge lies just past the thumb's root (the fingers go towards -y), as a phone lies in a real
    // hand, and the palm's front lies on the face it holds.
    const restInHand = new THREE.Vector3(0, FLAT_NEAR_EDGE - g.across, PALM_FRONT - 0.4);
    const origin = g.rest.clone().sub(ex.clone().multiplyScalar(restInHand.x)).sub(ey.clone().multiplyScalar(restInHand.y)).sub(ez.clone().multiplyScalar(restInHand.z));
    return new THREE.Matrix4().makeBasis(ex, ey, ez).setPosition(origin);
  }
  const along = g.either && k < 0 ? g.other.clone().sub(g.thumb) : g.thumb.clone().sub(g.other);
  const len = along.length();
  const { ex, ey, ez } = handBasis(along, g.palm, k);
  const reachFromIndex = 1.5 * FINGER_STEP + FINGER_RADII[0] + 0.5;
  const hook = hookPoint(g.r);
  hook.x = -k * Math.max(0, reachFromIndex - len / 2);
  const mid = g.thumb.clone().add(g.other).multiplyScalar(0.5);
  const origin = mid.clone().sub(ex.clone().multiplyScalar(hook.x)).sub(ey.clone().multiplyScalar(hook.y)).sub(ez.clone().multiplyScalar(hook.z));
  return new THREE.Matrix4().makeBasis(ex, ey, ez).setPosition(origin);
}

export type Grip = {
  /** Hand frame in the object's space. */
  hand: THREE.Matrix4;
  /** Object in the hand's space. */
  object: THREE.Matrix4;
  fingers: number[][];
  thumb: ThumbGrip;
};

const GRIPS = new WeakMap<Graspable, Map<number, Grip>>();

/** The whole grip of hand `k` on an object: computed once per object and hand. */
export function gripOn(o: Graspable, k: number): Grip {
  let byHand = GRIPS.get(o);
  if (!byHand) GRIPS.set(o, (byHand = new Map()));
  const known = byHand.get(k);
  if (known) return known;
  const hand = handOnSurface(o.grab, k);
  const object = hand.clone().invert();
  const dist = (p: THREE.Vector3) => distanceTo(o.solids, p.clone().applyMatrix4(hand));
  // From the index to the little finger, each one solved next to the one before.
  const fingers: number[][] = [];
  const byId = [0, 1, 2, 3].map((id) => (id - 1.5) / k);
  let before: number[] | undefined;
  for (const u of byId) fingers[FINGER_SLOTS.indexOf(u as (typeof FINGER_SLOTS)[number])] = before = closeFinger(dist, u, k, before);
  const over = o.grab.kind === "flat" && o.grab.thumbOver !== false ? PALM_FRONT - 0.4 - o.grab.deep : undefined;
  const thumb = closeThumb(dist, k, FINGER_SLOTS.flatMap((u, i) => fingerBones(u, k, fingers[i])), over);
  const grip = { hand, object, fingers, thumb };
  byHand.set(k, grip);
  return grip;
}

/** The smallest clearance between any bone of a grip and the object: negative means a finger goes in. */
export function gripClearance(o: Graspable, k: number) {
  const g = gripOn(o, k);
  const dist = (p: THREE.Vector3) => distanceTo(o.solids, p.clone().applyMatrix4(g.hand));
  let worst = Infinity;
  FINGER_SLOTS.forEach((u, i) => fingerBones(u, k, g.fingers[i]).forEach((b) => (worst = Math.min(worst, boneClearance(dist, b)))));
  thumbBones(k, g.thumb.c, g.thumb.tip, g.thumb.lift).forEach((b) => (worst = Math.min(worst, boneClearance(dist, b))));
  return worst;
}
