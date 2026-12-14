// Animals and birds from models made in a 3D program (glTF with a skeleton and its own animations), for the
// "real" look. The scene says where it goes and what it does, as with the built ones; here that picks and
// mixes the model's clips, and a walk plays as fast as the path goes so the feet don't slide.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import { useVideoConfig } from "remotion";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { clamp, lerp, pathAt, pathDistance, smoother, type PathKey, type Vec3, rnd } from "../math";
import { ContactShadow } from "../shadow";
import { useLoaded } from "../stage";
import { useWorld } from "../World";
import { bindLoose, buildLegs, cycleLength, layTail, poseLegs, settleBody, type LegsRig, type LegsSpec } from "./legs";
import { kitMedia } from "../library";

/** What the scene can ask of a model; each maps to one of its clips (or several, mixed). */
export type Doing = "stand" | "walk" | "trot" | "run" | "sit" | "lie" | "eat" | "fly" | "glide" | "swim";

/** How each model is used: where it is, how big, which clip does what. */
export type RiggedSpec = {
  /** glTF in the project (`media/x/scene.gltf`). */
  src: string;
  /** Metres from nose to tail (or beak to tail): the model is scaled to it, unless `height` is given. */
  length: number;
  /** Metres from the ground to the top of its head, standing: scales it instead of `length`. */
  height?: number;
  /** Degrees the model is turned inside, so it looks to +z. */
  front?: number;
  /** Clip names by what they do; a missing one falls back to `stand`. */
  clips: Partial<Record<Doing, string>>;
  /** Seconds of a clip to keep, where a clip holds several moves one after another. */
  ranges?: Partial<Record<Doing, readonly [number, number]>>;
  /** Clips that play once and then hold their last pose (sitting down, lying down). */
  once?: readonly Doing[];
  /** Metres it goes in one loop of each moving clip; measured from its feet when left out. */
  stride?: Partial<Record<Doing, number>>;
  /** Names of meshes to hide (a vest, a logo, a ground plane). */
  hide?: RegExp;
  /** Bones that the kit moves itself, for what the model has no clip for: looking round, pecking, a flick of the tail. */
  bones?: { head?: string; neck?: string; tail?: string };
  /** Goes along the ground in hops (small birds) when it has no walk clip. */
  hops?: boolean;
  /** Another model for when it flies: a bird's own model made in flight. */
  flight?: RiggedSpec;
  /** Legs the kit moves itself, for a model without a walk: steps, sitting, lying. */
  legs?: LegsSpec;
  /** A bone whose clips carry the body forward (not the root): it is held where it rests across (x and z), so the path moves the body. */
  pin?: string;
};

/** How a coat changes the model's own colours. */
export type Tint = {
  /** Multiplies the colour. */
  color?: string;
  /** 0 grey, 1 as it is, more is stronger. */
  saturation?: number;
  /** Over 1 darkens the mid tones, under 1 lightens them. */
  gamma?: number;
  /** A darker saddle on the back (a shepherd's): colour and how much. */
  saddle?: { color: string; amount: number; from: number };
};

const gltfs = new Map<string, Promise<GLTF>>();
function loadGltf(src: string) {
  let p = gltfs.get(src);
  if (!p) {
    p = new GLTFLoader().loadAsync(kitMedia(src));
    gltfs.set(src, p);
  }
  return p;
}

const TINT_GLSL = /* glsl */ `
  {
    float grey = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 c = max(mix(vec3(grey), diffuseColor.rgb, tintSaturation), 0.0);
    c = pow(c, vec3(tintGamma)) * tintColor;
    float back = smoothstep(saddleFrom, saddleFrom + 0.12, vTintUp);
    diffuseColor.rgb = mix(c, saddleColor, back * saddleAmount);
  }`;

/** A model's material with a coat's colours: the picture is the same, its tone is not. */
function tinted(m: THREE.Material, t: Tint): THREE.Material {
  const c = m.clone() as THREE.MeshStandardMaterial;
  c.onBeforeCompile = (sh) => {
    sh.uniforms.tintColor = { value: new THREE.Color(t.color ?? "#ffffff") };
    sh.uniforms.tintSaturation = { value: t.saturation ?? 1 };
    sh.uniforms.tintGamma = { value: t.gamma ?? 1 };
    sh.uniforms.saddleColor = { value: new THREE.Color(t.saddle?.color ?? "#000000") };
    sh.uniforms.saddleAmount = { value: t.saddle?.amount ?? 0 };
    sh.uniforms.saddleFrom = { value: t.saddle?.from ?? 1 };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vTintUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTintUp = normal.y;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 tintColor;\nuniform float tintSaturation;\nuniform float tintGamma;\nuniform vec3 saddleColor;\nuniform float saddleAmount;\nuniform float saddleFrom;\nvarying float vTintUp;")
      .replace("#include <map_fragment>", `#include <map_fragment>\n${TINT_GLSL}`);
  };
  c.customProgramCacheKey = () => "nyxs-tint";
  return c;
}

/** The box of what is shown: hidden parts (a perch, a ground plane) don't count. */
function shownBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) return;
    box.union(new THREE.Box3().setFromObject(m, true));
  });
  return box;
}

/** Where it stands on the ground, in the holder's space: the middle of its lowest points (its feet). */
function feetPoint(holder: THREE.Object3D): THREE.Vector3 {
  holder.updateMatrixWorld(true);
  const pts: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  holder.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) return;
    const n = m.geometry.getAttribute("position")?.count ?? 0;
    const step = Math.max(1, Math.floor(n / 3000));
    for (let i = 0; i < n; i += step) pts.push(m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).clone());
  });
  if (!pts.length) return new THREE.Vector3();
  // Only the middle of the body: the tips of a tail or of wings may hang as low as the feet.
  const box = new THREE.Box3().setFromPoints(pts);
  const c = box.getCenter(new THREE.Vector3());
  const sz = box.getSize(new THREE.Vector3());
  const mid = pts.filter((p) => Math.abs(p.x - c.x) < sz.x * 0.25 && Math.abs(p.z - c.z) < sz.z * 0.25);
  const use = mid.length > 20 ? mid : pts;
  const low = Math.min(...use.map((p) => p.y));
  const high = Math.max(...use.map((p) => p.y));
  const feet = use.filter((p) => p.y < low + (high - low) * 0.08);
  const at = feet.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / feet.length);
  return holder.worldToLocal(at);
}

/** The bone everything hangs from: the one whose position track moves the whole body. */
function rootBone(root: THREE.Object3D): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && (o as THREE.Bone).isBone) found = o as THREE.Bone;
  });
  return found;
}

/**
 * The clip in place: a walk made going forward loses its drift, so the path moves the body instead.
 * Returns the clip and how far its root went in one loop (metres of the model, unscaled).
 */
function inPlace(clip: THREE.AnimationClip, root: string | null): { clip: THREE.AnimationClip; drift: number } {
  const c = clip.clone();
  let drift = 0;
  for (const tr of c.tracks) {
    if (!root || tr.name !== `${root}.position`) continue;
    const v = tr.values;
    const n = v.length / 3;
    if (n < 2) continue;
    const dx = v[(n - 1) * 3] - v[0];
    const dz = v[(n - 1) * 3 + 2] - v[2];
    drift = Math.hypot(dx, dz);
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0 : i / (n - 1);
      v[i * 3] -= dx * k;
      v[i * 3 + 2] -= dz * k;
    }
  }
  return { clip: c, drift };
}

/** The lowest bones: feet, paws, toes. */
function feetOf(root: THREE.Object3D): THREE.Object3D[] {
  const bones: THREE.Bone[] = [];
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone && !o.children.some((k) => (k as THREE.Bone).isBone)) bones.push(o as THREE.Bone);
  });
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const ys = bones.map((b) => b.getWorldPosition(p).y);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  return bones.filter((_, i) => ys[i] < low + (high - low) * 0.12);
}

/** How far a loop of a clip takes the animal: as far as a foot goes back while it's down (model units). */
function measureStride(root: THREE.Object3D, mixer: THREE.AnimationMixer, clip: THREE.AnimationClip, feet: THREE.Object3D[], forward: THREE.Vector3): number {
  const action = mixer.clipAction(clip);
  mixer.stopAllAction();
  action.play();
  let best = 0;
  const p = new THREE.Vector3();
  for (const f of feet) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= 48; i++) {
      action.time = (clip.duration * i) / 48;
      mixer.update(0);
      root.updateMatrixWorld(true);
      const z = f.getWorldPosition(p).dot(forward);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    best = Math.max(best, hi - lo);
  }
  mixer.stopAllAction();
  return best;
}

type Rig = {
  root: THREE.Group;
  holder: THREE.Group;
  /** Between the holder and the model, at its feet: tips the whole body (pecking, a hop). */
  tilt: THREE.Group;
  bones: { head?: THREE.Object3D; neck?: THREE.Object3D; tail?: THREE.Object3D };
  legs: LegsRig | null;
  /** The pinned bone, where it rests, and which way is up in its parent's space (models made Z-up differ). */
  pin?: { o: THREE.Object3D; p: THREE.Vector3; up: THREE.Vector3 };
  /** Where its feet are, in the holder's space: it tips over them to peck. */
  feet: THREE.Vector3;
  /** Every bone as it was built: each frame starts from it, so nothing the kit turns adds up from frame to frame. */
  rest: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[];
  mixer: THREE.AnimationMixer;
  clips: Partial<Record<Doing, THREE.AnimationClip>>;
  /** Metres a loop goes, at the size it is drawn. */
  stride: Partial<Record<Doing, number>>;
  scale: number;
  dispose: () => void;
};

function buildRig(gltf: GLTF, spec: RiggedSpec, tint: Tint | undefined): Rig {
  const root = SkeletonUtils.clone(gltf.scene) as THREE.Group;
  const made: THREE.Material[] = [];
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    if (spec.hide?.test(m.name) || spec.hide?.test(m.parent?.name ?? "")) {
      m.visible = false;
      return;
    }
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((mat) => {
      const sm = mat as THREE.MeshStandardMaterial;
      // Fur and feathers are never metal: some models come with a metal map that made feathers shine like gold.
      if (sm.isMeshStandardMaterial) {
        sm.metalness = 0;
        sm.metalnessMap = null;
        sm.roughness = Math.max(sm.roughness, 0.55);
        sm.needsUpdate = true;
      }
      // Hair and feathers as see-through cards are cut out: they sort and shade right that way.
      if (sm.transparent || sm.alphaTest > 0) {
        sm.transparent = false;
        sm.alphaTest = Math.max(sm.alphaTest, 0.4);
        sm.depthWrite = true;
      }
      if (!tint) return mat;
      const t = tinted(mat, tint);
      made.push(t);
      return t;
    });
    m.material = Array.isArray(m.material) ? mats : mats[0];
  });
  const holder = new THREE.Group();
  const tilt = new THREE.Group();
  holder.rotation.y = ((spec.front ?? 0) * Math.PI) / 180;
  holder.add(tilt);
  tilt.add(root);
  holder.updateMatrixWorld(true);
  const mixer = new THREE.AnimationMixer(root);
  const top = rootBone(root);
  const byName = new Map(gltf.animations.map((c) => [c.name, c]));
  const clips: Rig["clips"] = {};
  const drift: Partial<Record<Doing, number>> = {};
  for (const [doing, name] of Object.entries(spec.clips) as [Doing, string][]) {
    const raw = byName.get(name);
    if (!raw) continue;
    const { clip, drift: d } = inPlace(raw, top?.name ?? null);
    clips[doing] = clip;
    drift[doing] = d;
  }
  // Its size at rest, standing: the box of the stand clip's first pose.
  if (clips.stand) {
    const a = mixer.clipAction(clips.stand);
    a.play();
    a.time = 0;
    mixer.update(0);
    mixer.stopAllAction();
  }
  const box = shownBox(holder);
  const size = box.getSize(new THREE.Vector3());
  const scale = spec.height ? spec.height / Math.max(1e-4, size.y) : spec.length / Math.max(1e-4, size.z);
  const forward = new THREE.Vector3(0, 0, 1);
  const feet = feetOf(holder);
  const stride: Rig["stride"] = {};
  for (const doing of ["walk", "trot", "run", "swim"] as const) {
    const clip = clips[doing];
    if (!clip) continue;
    const measured = spec.stride?.[doing] ?? ((drift[doing] ?? 0) > 1e-3 ? drift[doing]! * scale : measureStride(holder, mixer, clip, feet, forward) * scale);
    stride[doing] = Math.max(0.02, measured);
  }
  // Stand on the ground, its feet at y 0, over the middle of where it is: some models have their origin at the tail.
  const rest = shownBox(holder);
  const middle = rest.getCenter(new THREE.Vector3());
  const back = new THREE.Vector3(middle.x, rest.min.y, middle.z).applyQuaternion(holder.quaternion.clone().invert());
  root.position.sub(back);
  // The loader takes dots and spaces out of names: look them up the same way.
  const bone = (name?: string) => (name ? (root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) ?? undefined) : undefined);
  const bones = { head: bone(spec.bones?.head), neck: bone(spec.bones?.neck), tail: bone(spec.bones?.tail) };
  holder.updateMatrixWorld(true);
  if (spec.legs?.loose) bindLoose(root, spec.legs.loose);
  const stand = clips.stand;
  const sway = (u: number) => {
    if (!stand) return;
    const a = mixer.clipAction(stand);
    a.play();
    a.time = u * stand.duration;
    mixer.update(0);
  };
  const legs = spec.legs ? buildLegs(holder, spec.legs, tilt, { tail: bones.tail, neck: bones.neck, sway }) : null;
  mixer.stopAllAction();
  const pose: Rig["rest"] = [];
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) pose.push({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
  });
  const pinned = spec.pin ? pose.find((r) => r.o.name === THREE.PropertyBinding.sanitizeNodeName(spec.pin!)) : undefined;
  let pin: Rig["pin"];
  if (pinned?.o.parent) {
    const q = pinned.o.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    pin = { o: pinned.o, p: pinned.p, up: new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize() };
  }
  const standsAt = feetPoint(holder);
  return { root, holder, tilt, bones, legs, rest: pose, pin, feet: standsAt, mixer, clips, stride, scale, dispose: () => made.forEach((m) => m.dispose()) };
}

export type RiggedKey = { at: number; doing: Doing; over?: number };

export type RiggedProps = {
  spec: RiggedSpec;
  tint?: Tint;
  position?: Vec3;
  path?: readonly PathKey[];
  /** Degrees: 0 looks at the usual camera, 90 to the right. With a path it looks where it goes. */
  turn?: number;
  /** What it does when it isn't going anywhere; keys mix from one into the next. */
  doing?: Doing | readonly RiggedKey[];
  /** Times its natural size. */
  size?: number;
  seed?: number;
  shadow?: boolean;
  /** In the air along the path it flies; on the ground it walks. Birds only. */
  canFly?: boolean;
};

/** How much of each standing action at a frame. */
function weightsAt(doing: RiggedProps["doing"], frame: number): { now: Partial<Record<Doing, number>>; since: Partial<Record<Doing, number>> } {
  if (!doing) return { now: { stand: 1 }, since: { stand: frame } };
  if (typeof doing === "string") return { now: { [doing]: 1 }, since: { [doing]: frame } };
  let now: Partial<Record<Doing, number>> = {};
  const since: Partial<Record<Doing, number>> = {};
  doing.forEach((k, i) => {
    if (i > 0 && frame < k.at) return;
    const t = i === 0 ? 1 : smoother((frame - k.at) / Math.max(1, k.over ?? 12));
    const next: Partial<Record<Doing, number>> = {};
    for (const [d, w] of Object.entries(now) as [Doing, number][]) next[d] = w * (1 - t);
    next[k.doing] = (next[k.doing] ?? 0) + t;
    now = next;
    since[k.doing] = frame - (i === 0 ? 0 : k.at);
  });
  return { now, since };
}

const frac = (u: number) => ((u % 1) + 1) % 1;
const AXIS = new THREE.Vector3();
const Q = new THREE.Quaternion();
const PQ = new THREE.Quaternion();

/** Turns a bone by `angle` around an axis given in the world, whatever its own axes are. */
function turnBone(bone: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number) {
  if (!bone?.parent || Math.abs(angle) < 1e-5) return;
  bone.parent.getWorldQuaternion(PQ).invert();
  AXIS.copy(axis).applyQuaternion(PQ).normalize();
  bone.quaternion.premultiply(Q.setFromAxisAngle(AXIS, angle));
  bone.updateMatrixWorld(true);
}

/** Plays a rig's clips by weight; moving clips go as far as the path does. */
function play(rig: Rig, spec: RiggedSpec, weights: Map<Doing, number>, since: Partial<Record<Doing, number>>, frame: number, gone: number, size: number, seed: number, fps: number) {
  for (const r of rig.rest) {
    r.o.position.copy(r.p);
    r.o.quaternion.copy(r.q);
    r.o.scale.copy(r.s);
  }
  rig.mixer.stopAllAction();
  for (const [d, w] of weights) {
    const clip = rig.clips[d] ?? rig.clips.stand ?? Object.values(rig.clips)[0];
    if (!clip || w <= 1e-3) continue;
    const action = rig.mixer.clipAction(clip);
    action.play();
    action.enabled = true;
    action.setEffectiveWeight(w);
    let t = rig.stride[d] ? (gone / (rig.stride[d]! * size)) * clip.duration : ((since[d] ?? frame) + seed * 17) / fps;
    const range = spec.ranges?.[d];
    if (range) {
      const [a, b] = range;
      const span = Math.max(0.01, b - a);
      t = spec.once?.includes(d) ? Math.min(a + t, b) : a + (t % span);
    } else t = spec.once?.includes(d) ? Math.min(t, clip.duration - 1e-3) : ((t % clip.duration) + clip.duration) % clip.duration;
    action.time = t;
  }
  rig.mixer.update(0);
  if (rig.pin) {
    // Only its height is kept: across, it stays where it rests.
    const { o, p, up } = rig.pin;
    const rise = o.position.clone().sub(p).dot(up);
    o.position.copy(p).addScaledVector(up, rise);
  }
}

/** An animal from a model with its own skeleton and clips. */
export const Rigged: React.FC<RiggedProps> = ({ spec, tint, position = [0, 0, 0], path, turn = 0, doing = "stand", size = 1, seed = 1, shadow = true, canFly = false }) => {
  const { frame } = useWorld();
  const { fps } = useVideoConfig();
  const gltf = useLoaded(`rigged ${spec.src}`, () => loadGltf(spec.src));
  const flightGltf = useLoaded(`rigged flight ${spec.flight?.src ?? "none"}`, () => (spec.flight ? loadGltf(spec.flight.src) : Promise.resolve(null)));
  const tintKey = JSON.stringify(tint ?? null);
  const rig = useMemo(() => (gltf ? buildRig(gltf, spec, tint) : null), [gltf, spec, tintKey]);
  const flightRig = useMemo(() => (flightGltf && spec.flight ? buildRig(flightGltf, spec.flight, tint) : null), [flightGltf, spec, tintKey]);
  useEffect(() => () => rig?.dispose(), [rig]);
  useEffect(() => () => flightRig?.dispose(), [flightRig]);

  let at: Vec3 = path?.[0]?.pos ?? position;
  let heading = (turn * Math.PI) / 180;
  let speed = 0;
  let gone = 0;
  let fly = 0;
  let climb = 0;
  if (path && path.length > 1) {
    const first = path[0].at;
    const last = path[path.length - 1].at;
    at = pathAt(path, frame);
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (let k = -5; k <= 5; k++) {
      const f = clamp(frame + k, first, last);
      const a = pathAt(path, f - 0.5);
      const b = pathAt(path, f + 0.5);
      dx += b[0] - a[0];
      dy += b[1] - a[1];
      dz += b[2] - a[2];
    }
    for (let f = frame; Math.hypot(dx, dz) < 1e-4 && f > first; f -= 2) {
      const a = pathAt(path, f - 2);
      const b = pathAt(path, f);
      dx = b[0] - a[0];
      dz = b[2] - a[2];
    }
    // Not moved yet: it already looks where it will go.
    for (let f = frame; Math.hypot(dx, dz) < 1e-4 && f < last; f += 2) {
      const a = pathAt(path, f);
      const b = pathAt(path, f + 2);
      dx = b[0] - a[0];
      dz = b[2] - a[2];
    }
    if (Math.hypot(dx, dz) > 1e-5) heading = Math.atan2(dx, dz);
    climb = clamp(Math.atan2(dy, Math.hypot(dx, dz) + 1e-4), -0.6, 0.6);
    speed = (pathDistance(path, frame + 0.5) - pathDistance(path, frame - 0.5)) * fps;
    gone = pathDistance(path, frame);
    if (canFly) {
      // Off the ground: it flies. Looked at around the frame, so it takes off in time.
      for (let k = -5; k <= 5; k++) fly += pathAt(path, frame + k)[1] > spec.length * size * 0.3 ? 1 / 11 : 0;
      fly = smoother(fly);
    }
  }
  const inAir = !!flightRig && fly > 0.5;

  useFrame(() => {
    if (!rig) return;
    const t = frame / fps + seed * 2.3;
    const moving = smoother(clamp(speed / Math.max(0.05, spec.length * size * 0.6)));
    const { now, since } = weightsAt(doing, frame);
    // Which moving clip: the one whose own speed is nearest, mixed with the next across the gap.
    const gaits = (["walk", "trot", "run"] as const).filter((g) => rig.clips[g]);
    const naturalSpeed = (g: Doing) => ((rig.stride[g] ?? 0) * size) / (rig.clips[g]!.duration || 1);
    const gaitWeights: Partial<Record<Doing, number>> = {};
    if (gaits.length) {
      let i = 0;
      while (i + 1 < gaits.length && speed > (naturalSpeed(gaits[i]) + naturalSpeed(gaits[i + 1])) / 2) i++;
      gaitWeights[gaits[i]] = 1;
      const j = speed > naturalSpeed(gaits[i]) ? i + 1 : i - 1;
      if (j >= 0 && j < gaits.length) {
        const k = clamp(Math.abs(speed - naturalSpeed(gaits[i])) / Math.max(1e-3, Math.abs(naturalSpeed(gaits[j]) - naturalSpeed(gaits[i]))) * 0.5);
        gaitWeights[gaits[i]] = 1 - k;
        gaitWeights[gaits[j]] = k;
      }
    }
    const walks = gaits.length > 0 || !!rig.legs;
    const ground = walks ? (1 - moving) * (1 - fly) : 1 - fly;
    const weights = new Map<Doing, number>();
    const add = (d: Doing, w: number) => weights.set(d, (weights.get(d) ?? 0) + w);
    // With legs of its own the idle keeps playing under the steps: they only move the legs and the body.
    const idle = rig.legs ? 1 - fly : ground;
    for (const [d, w] of Object.entries(now) as [Doing, number][]) add(rig.clips[d] ? d : "stand", w * idle);
    for (const [g, w] of Object.entries(gaitWeights) as [Doing, number][]) add(g, w * moving * (1 - fly));
    if (fly > 0 && !flightRig) add(rig.clips.glide && Math.sin(frame / 40 + seed) > 0.4 ? "glide" : "fly", fly);
    play(rig, spec, weights, since, frame, gone, size, seed, fps);

    // What the model has no clip for, the kit does: hops, pecks, glances, breath and the tail.
    const small = spec.length * size;
    let shift = 0;
    let up = 0;
    let air = 0;
    if (!walks && spec.hops) {
      const hop = 0.5 * small;
      const u = frac(gone / hop);
      air = u > 0.42 ? (u - 0.42) / 0.58 : 0;
      shift = (smoother(air) - u) * hop * moving * (1 - fly);
      up = Math.sin(Math.PI * air) * 0.13 * small * moving * (1 - fly);
    }
    const eat = rig.clips.eat ? 0 : (now.eat ?? 0) * (1 - moving) * (1 - fly);
    const bout = smoother(clamp(0.8 + 1.6 * Math.sin(t * 0.7 + seed)));
    const peck = eat * bout * (0.72 + 0.28 * Math.max(0, Math.sin(t * 10.5)) ** 3);
    const glance = (salt: string) => {
      const n = Math.floor(t * 1.15);
      const k = smoother((t * 1.15 - n) / 0.13);
      return (lerp(rnd(salt, seed, n - 1) - 0.5, rnd(salt, seed, n) - 0.5, k)) * (1 - peck) * (1 - fly);
    };
    rig.holder.position.set(at[0] + Math.sin(heading) * shift, at[1] + up, at[2] + Math.cos(heading) * shift);
    rig.holder.rotation.y = heading + ((spec.front ?? 0) * Math.PI) / 180;
    rig.holder.scale.setScalar(rig.scale * size);
    let phase = 0;
    if (rig.legs && path && path.length > 1) {
      // Steps counted along the path, each as long as the foot goes back while it's down: the feet don't slide.
      const s0 = rig.scale * size;
      let before = pathDistance(path, path[0].at);
      for (let f = path[0].at; f < frame; f++) {
        const to = Math.min(f + 1, frame);
        const now2 = pathDistance(path, to);
        phase += (now2 - before) / Math.max(1e-4, cycleLength(rig.legs, s0, ((now2 - before) / (to - f)) * fps));
        before = now2;
      }
    }
    const legPose = rig.legs ? { speed: speed * (1 - fly), phase, sit: rig.clips.sit ? 0 : (now.sit ?? 0), lie: rig.clips.lie ? 0 : (now.lie ?? 0), time: t } : null;
    const tip = peck * 0.75 - Math.sin(Math.PI * air) * 0.12 * moving + (rig.legs ? 0 : Math.sin(t * 3.1) * 0.006);
    let pitch = tip;
    if (rig.legs && legPose) pitch = settleBody(rig.legs, rig.holder, rig.tilt, legPose, tip).pitch;
    else {
      // Turned round its feet to peck: they stay where they are.
      const pz = rig.feet.z;
      rig.tilt.rotation.x = pitch;
      rig.tilt.position.set(0, pz * Math.sin(pitch), pz - pz * Math.cos(pitch));
    }
    const back = pitch - tip;
    rig.holder.visible = !inAir;
    rig.holder.updateMatrixWorld(true);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.holder.quaternion);
    const upAxis = new THREE.Vector3(0, 1, 0);
    if (spec.bones) {
      // The head stays level as the body tips back to sit.
      turnBone(rig.bones.neck, right, peck * 0.35 - back * 0.5);
      turnBone(rig.bones.head, right, peck * 0.3 + glance("hx") * 0.25);
      turnBone(rig.bones.head, upAxis, glance("hy") * 0.9);
      const flick = Math.max(0, Math.sin(t * 1.7 + seed)) ** 14 * Math.sin(t * 22) * 0.2;
      const down = legPose ? clamp(legPose.sit + legPose.lie) * (1 - moving) : 0;
      turnBone(rig.bones.tail, right, -flick * (1 - down) - peck * 0.3);
      if (rig.legs && legPose) {
        layTail(rig.legs, rig.holder, legPose);
        // On the ground it sweeps it instead of going up and down.
        turnBone(rig.bones.tail, upAxis, flick * down);
      }
    }
    if (rig.legs && legPose) poseLegs(rig.legs, rig.holder, { ...legPose, pitch }, rig.tilt);

    if (flightRig && spec.flight) {
      const fw = new Map<Doing, number>([[flightRig.clips.fly ? "fly" : "stand", 1]]);
      play(flightRig, spec.flight, fw, { fly: frame, stand: frame }, frame, 0, size, seed, fps);
      flightRig.holder.position.set(at[0], at[1], at[2]);
      flightRig.holder.rotation.y = heading + ((spec.flight.front ?? 0) * Math.PI) / 180;
      flightRig.tilt.rotation.x = -climb * 0.8;
      flightRig.holder.scale.setScalar(flightRig.scale * size);
      flightRig.holder.visible = inAir;
      flightRig.holder.updateMatrixWorld(true);
    }
  }, -6);

  if (!rig) return null;
  return (
    <>
      <primitive object={rig.holder} />
      {flightRig ? <primitive object={flightRig.holder} /> : null}
      {shadow ? <ContactShadow position={[at[0], 0, at[2]]} turn={(heading * 180) / Math.PI + 90} size={spec.length * size * 0.9} strength={0.42 * clamp(1 - at[1] / (spec.length * size * 2))} /> : null}
    </>
  );
};
