// Animals with a whole body: bones, a skin over their muscles, hair, eyes and manes, lit and inked as the set is.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import { useVideoConfig } from "remotion";
import * as THREE from "three";
import { ContactShadow } from "../shadow";
import { clamp, lerp, pathAt, pathDistance, smoother, type PathKey, type Vec3 } from "../math";
import { blinkAt } from "../poses";
import { NO_INK } from "../pipeline";
import { useWorld, useWorldLook } from "../World";
import { furMaterial, makeEyes, makeSkeleton, skinnedMeshes } from "./body";
import { furredMeshes, realEyes } from "./real";
import { REAL_BODY, REAL_EYES, REAL_FUR, REAL_STRIDE } from "./realSpecies";
import { ANIMAL_MODELS, ANIMAL_TINTS } from "./realModels";
import { Rigged } from "./rigged";
import { skinOf, type Skin } from "./mesh";
import { bonesOf, strideOf, type Action } from "./motion";
import { SPECIES, type AnimalKind, type Species } from "./species";

const skins = new Map<string, Skin[]>();
function skinsOf(kind: AnimalKind, coat: string, species: Species, real = false): Skin[] {
  const key = `${kind}|${coat}|${real}`;
  let had = skins.get(key);
  if (!had) {
    const c = (real && REAL_BODY[kind].coats?.[coat]) || species.coats[coat];
    const muscles = real ? REAL_BODY[kind].muscles : species.muscles;
    had = species.parts.map((part) => skinOf(species.joints, muscles(c.parts), part, c.base, part === "body" ? species.cell * (real ? 0.85 : 1) : species.cell * (part === "nose" ? 0.4 : 0.7), c.coat));
    skins.set(key, had);
  }
  return had;
}

function bodyOf(kind: AnimalKind, coat: string, species: Species, real: boolean) {
  const c = species.coats[coat];
  const at = new Map(species.joints.map((j) => [j.name, j.at]));
  const { root, bones, skeleton } = makeSkeleton(species.joints);
  const head = bones.get("head")!;
  const h = at.get("head")!;
  const dispose: { dispose: () => void }[] = [];
  let eyes: { eye: THREE.Object3D; lid: THREE.Object3D }[];
  if (real) {
    const skins = skinsOf(kind, coat, species, true);
    dispose.push(...furredMeshes(root, skeleton, species.joints, skins.map((skin, i) => ({ skin, bare: species.parts[i] === "nose" })), REAL_FUR[kind][coat]));
    const e = REAL_EYES[kind];
    eyes = realEyes(head, h, { ...species.eye, ...REAL_BODY[kind].eye }, e.rim, dispose, e.size);
  } else {
    const fur = furMaterial(species.fur.fine, species.fur.strength);
    dispose.push(fur, ...skinnedMeshes(root, skeleton, skinsOf(kind, coat, species), fur));
    eyes = makeEyes(head, h, species.eye, c.parts.lid ?? c.parts.brow ?? c.parts.top ?? c.base, dispose);
  }
  const bristle = new THREE.MeshBasicMaterial({ color: "#f4efe8" });
  const whisker = new THREE.MeshStandardMaterial({ color: "#e9e4dc", roughness: 0.4 });
  dispose.push(bristle, whisker);
  for (const w of species.whiskers ?? []) {
    const from = new THREE.Vector3(w.from[0] - h[0], w.from[1] - h[1], w.from[2] - h[2]);
    const to = new THREE.Vector3(w.to[0] - h[0], w.to[1] - h[1], w.to[2] - h[2]);
    const g = new THREE.CylinderGeometry(0.0002, 0.0007, from.distanceTo(to), 5);
    const m = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(g, bristle);
    m.position.copy(from).lerp(to, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    m.layers.set(NO_INK);
    if (real) m.material = whisker;
    head.add(m);
    dispose.push(g);
  }
  return { root, bones, eyes, dispose: () => dispose.forEach((x) => x.dispose()) };
}

export type ActionKey = { at: number; action: Action; over?: number };
export type AnimalProps = {
  kind: AnimalKind;
  /** Dog: golden, shepherd, white, black. Cat: orange, grey, black, white. */
  coat?: string;
  /** Where it stands. */
  position?: Vec3;
  /** Goes along this path: it walks, trots or gallops as fast as it has to, and its feet don't slide. */
  path?: readonly PathKey[];
  /** Degrees: 0 looks at the usual camera, 90 to the right. With a path it looks where it goes. */
  turn?: number;
  action?: Action | readonly ActionKey[];
  /** Where the head turns, degrees: to its left, and up. */
  look?: readonly [number, number];
  /** 0..1, or a function of the frame: barks, meows, neighs. */
  mouth?: number | ((frame: number) => number);
  /** 0 calm .. 1 very happy: the tail wags. */
  mood?: number;
  size?: number;
  seed?: number;
  shadow?: boolean;
};

/** How much of an action at a frame, over the ones before. */
function actionAt(a: AnimalProps["action"], frame: number): Record<Action, number> {
  const out: Record<Action, number> = { stand: 0, sit: 0, lie: 0, eat: 0 };
  if (!a) return out;
  if (typeof a === "string") return { ...out, [a]: 1 };
  let now = { ...out };
  a.forEach((k, i) => {
    const t = i === 0 ? 1 : smoother((frame - k.at) / Math.max(1, k.over ?? 18));
    if (i > 0 && frame < k.at) return;
    now = Object.fromEntries((Object.keys(out) as Action[]).map((n) => [n, lerp(now[n], n === k.action ? 1 : 0, t)])) as Record<Action, number>;
  });
  return now;
}

/** An animal with a whole body, alive in its world. In the real look, a model of the kind if there is one. */
export const Animal: React.FC<AnimalProps> = (props) => {
  const model = useWorldLook() === "real" ? ANIMAL_MODELS[props.kind] : undefined;
  if (!model) return <DrawnAnimal {...props} />;
  const { kind, coat, position, path, turn, action, size, seed, shadow } = props;
  const tints = ANIMAL_TINTS[kind] ?? {};
  const tint = tints[coat && coat in tints ? coat : Object.keys(tints)[0]];
  const doing = typeof action === "string" ? action : action?.map((k) => ({ at: k.at, doing: k.action, over: k.over }));
  return <Rigged spec={model} tint={tint} position={position} path={path} turn={turn} doing={doing} size={size} seed={seed} shadow={shadow} />;
};

const DrawnAnimal: React.FC<AnimalProps> = ({ kind, coat, position = [0, 0, 0], path, turn = 0, action, look = [0, 0], mouth = 0, mood = 0.25, size = 1, seed = 1, shadow = true }) => {
  const { frame } = useWorld();
  const { fps } = useVideoConfig();
  const species: Species = SPECIES[kind];
  const name = coat && species.coats[coat] ? coat : Object.keys(species.coats)[0];
  const real = useWorldLook() === "real";
  const body = useMemo(() => bodyOf(kind, name, species, real), [kind, name, species, real]);
  useEffect(() => () => body.dispose(), [body]);

  let at: Vec3 = path?.[0]?.pos ?? position;
  let heading = (turn * Math.PI) / 180;
  let speed = 0;
  let phase = 0;
  const reach = species.reach * size;
  const long = real ? REAL_STRIDE[kind] : 1;
  if (path && path.length > 1) {
    at = pathAt(path, frame);
    const last = path[path.length - 1].at;
    // Where it goes, looked at a little ahead and behind so it turns and doesn't snap.
    let dx = 0;
    let dz = 0;
    for (let k = -5; k <= 5; k++) {
      const f = clamp(frame + k, path[0].at, last);
      const a = pathAt(path, f - 0.5);
      const b = pathAt(path, f + 0.5);
      dx += b[0] - a[0];
      dz += b[2] - a[2];
    }
    for (let f = frame; Math.hypot(dx, dz) < 1e-4 && f > path[0].at; f -= 2) {
      const a = pathAt(path, f - 2);
      const b = pathAt(path, f);
      dx = b[0] - a[0];
      dz = b[2] - a[2];
    }
    if (Math.hypot(dx, dz) > 1e-5) heading = Math.atan2(dx, dz);
    const paceAt = (f: number) => ((pathDistance(path, f + 0.5) - pathDistance(path, f - 0.5)) * fps) / reach;
    speed = paceAt(frame);
    let before = pathDistance(path, path[0].at);
    for (let f = path[0].at; f < frame; f++) {
      const to = Math.min(f + 1, frame);
      const now = pathDistance(path, to);
      phase += (now - before) / (strideOf(((now - before) / (to - f)) * fps / reach, long) * reach);
      before = now;
    }
  }

  useFrame(() => {
    const does = actionAt(action, frame);
    const b = bonesOf(species, {
      pace: speed, phase, sit: does.sit, lie: does.lie, eat: does.eat, lookYaw: (look[0] * Math.PI) / 180, lookPitch: (look[1] * Math.PI) / 180,
      mouth: clamp(typeof mouth === "function" ? mouth(frame) : mouth), time: frame / 30, mood, seed, long,
    });
    for (const j of species.joints) {
      const bone = body.bones.get(j.name)!;
      const r = b.turn[j.name] ?? [0, 0, 0];
      bone.rotation.set(r[0], r[1], r[2]);
    }
    const hip = species.joints[0].at;
    body.bones.get(species.joints[0].name)!.position.set(hip[0] + b.root[0], hip[1] + b.root[1], hip[2] + b.root[2]);
    const open = blinkAt(frame, seed + 3);
    for (const { eye, lid } of body.eyes) {
      eye.rotation.set(Math.sin(frame / 41 + seed) * 0.04, clamp((look[0] * Math.PI) / 180, -0.35, 0.35) * 0.4, 0);
      lid.rotation.x = lerp(1.2, -0.5, open);
    }
    body.root.position.set(at[0], at[1], at[2]);
    body.root.rotation.y = heading;
    body.root.scale.setScalar(size);
    body.root.updateMatrixWorld(true);
  }, -6);
  return (
    <>
      <primitive object={body.root} />
      {shadow ? <ContactShadow position={at} turn={(heading * 180) / Math.PI + 90} size={reach * 0.95} strength={0.42} /> : null}
    </>
  );
};
