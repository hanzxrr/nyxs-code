// The kit's drawn character in three dimensions: the same design, measured from the card's own drawing
// (puppet.ts, design units, 900 to the character's height), so from the front it is the card, and it
// keeps its shape when it turns. One piece for each part, so no seam shows: the head turned from the
// card's skull outline with the face as a decal, the hair one shell cut by the card's fringe, each arm and
// leg one bent tube from a round shoulder or hip. Ink as an inverted shell; a soft sheen like vinyl.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import { useRemotionEnvironment, useVideoConfig } from "remotion";
import * as THREE from "three";
import { builtOnce } from "./built";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { noteFigure, noteId, useFigureFrames } from "./audit";
import type { ExpressionKey, PoseKey } from "./poses";
import { edgeGeometry } from "./card";
import { gripOfDrawing, type Big, type Grip } from "./grip";
import { FINGERS, THUMB, fingerBase, fingerId, gripOn, thumbPose, type Graspable, type ThumbGrip } from "./grasp";
import { digitMesh, type DigitMesh } from "./hand3d";
import {
  BOOK,
  BOOK_GRASP,
  BOX,
  BOX_GRASP,
  BOTTLE,
  BOTTLE_GRASP,
  BRIEFCASE,
  BRIEFCASE_GRASP,
  CAN,
  CAN_GRASP,
  DRINK_LIP,
  GLASS,
  GLASS_GRASP,
  MUG,
  MUG_GRASP,
  NEWSPAPER,
  NEWSPAPER_GRASP,
  PHONE,
  PHONE_GRASP,
  BOUQUET_GRASP,
  COFFEE_CUP,
  COFFEE_CUP_GRASP,
  HAMMER,
  HAMMER_GRASP,
  HANDBAG,
  HANDBAG_GRASP,
  LETTER,
  LETTER_GRASP,
  REMOTE,
  REMOTE_GRASP,
  TABLET,
  TABLET_GRASP,
  THERMOS,
  THERMOS_GRASP,
  WATER_BOTTLE,
  WATER_BOTTLE_GRASP,
  FLASHLIGHT,
  FLASHLIGHT_GRASP,
  FORK_GRASP,
  KNIFE_GRASP,
  PAN,
  PAN_CENTRE,
  PAN_GRASP,
  SUITCASE,
  SUITCASE_GRASP,
  UMBRELLA_CLOSED,
  UMBRELLA_CLOSED_GRASP,
  UMBRELLA_GRASP,
  leftOf,
  suitcaseWheel,
} from "./objects3d";
import {
  RealBook,
  RealBottle,
  RealBouquet,
  RealBox,
  RealBriefcase,
  RealCan,
  RealCoffeeCup,
  RealGlass,
  RealHammer,
  RealHandbag,
  RealLetter,
  RealMug,
  RealNewspaper,
  RealPhone,
  RealRemote,
  RealTablet,
  RealThermos,
  RealWaterBottle,
  Lit,
} from "./propsreal";
import { RealFlashlight, RealFork, RealKnife, RealPan, RealSuitcase, RealUmbrella, RealUmbrellaClosed } from "./carryreal";
import { clamp, keyAt, lerp, pathAt, rad, smoother, type PathKey, type Vec3 } from "./math";
import { ANKLE_Y, pathWalkAt, walkAt, type Walk } from "./stride3d";
import { EXPRESSIONS, POSES, babbleAt, blinkAt, breathe, handOf, mixFace, mixHand, mixPose, walkPose, type Expression, type Face, type Hand as HandPose, type Limb, type Pose, type PoseName, type Reach } from "./poses";
import { DEFAULT_DESIGN, INK, shade, type Design, type Drawing, type Held, type HeldAt, type Shoes, type Worn } from "./puppet";
import { NO_INK } from "./pipeline";
import { FIGURE_SEAT, type P } from "./rig";
import { useWorld } from "./World";

/** Design units, as the card draws them. */
const H = 300;
const W = 296;
const TW = 176;
const NECK = 500;
const SHOULDER_Y = 478;
const HIP_Y = 250;
/** Units the hips go down at a full `squat`. */
const SQUAT_DROP = 118;
const FOOT_Y = 34;
const LEG = 112;
const BONE = 102;
const PALM = 30;
const INK_W = 9;
/** How deep the head is for its width. */
const DEPTH = 0.86;
/** The figure's measures, for pieces worn on it (`onHead`, `onBody`): head height and width, how deep the head is. */
export const FIGURE_UNITS = { H, W, DEPTH, NECK, SHOULDER_Y, HIP_Y, TW } as const;

/**
 * Where things are on a figure, to place pieces worn with `onHead` and `onBody` without reading this file. Design
 * units: 900 is the figure's height whatever its size in metres, so a piece placed here fits every figure.
 *
 * `head` is the space of `onHead`: the origin is under the middle of the chin, +y up, +x to the figure's left (the
 * picture's right from the front), +z out of the face. The skin of the face is `headFront(x, y)` in front of the
 * middle; a point on it is `[x, y, headFront(x, y)]`. The head is the same for every design (`headSize` only
 * scales the eyes).
 *
 * `body` is the space of `onBody`: the origin is on the ground between the feet, +y up, +z the way it faces. It
 * leans, sways and turns with the chest (the legs don't follow it). The clothes' own front and width at a height
 * come with `onBody` as a function (`BodyAt`); shoulders and hips are wider with `design.wide` (× `wide`).
 */
export const FIGURE_AT = {
  head: {
    /** Bottom of the chin. */
    chin: 0,
    /** The mouth's line. */
    mouth: H * 0.14,
    /** Middle of the nose; its tip is `noseFront` out of the face. */
    nose: H * 0.35,
    noseFront: (W / 2) * DEPTH + 40,
    /** Middle of the eyes, `eyeX` to each side. */
    eyes: H * 0.47,
    eyeX: W * 0.205,
    /** The brows, over the eyes. */
    brows: H * 0.47 + 62,
    /** Where hair ends on the forehead (a fringe), and where a hat's band sits. */
    forehead: H * 0.72,
    /** A cap's visor: the height and how far out of the middle its front edge is (it dips to the front). */
    visor: H * 0.72 - 34,
    visorFront: (W / 2) * 1.2,
    /** Top of the skull (hair and hats go over it). */
    crown: H,
    /** The widest of the head, `halfWidth` each side, where the ears are. */
    ears: H * 0.37,
    halfWidth: W / 2,
    /** How far the face is out of the middle at the eyes (`headFront` for any other point). */
    faceFront: (W / 2) * DEPTH,
  },
  body: {
    ground: 0,
    /** The ankle, and the knee standing. */
    ankle: 64,
    knee: HIP_Y - LEG,
    /** The hip joints, `hipX × wide` each side. */
    hips: HIP_Y,
    hipX: TW * 0.27,
    /** Where a shirt or jacket ends and a belt goes (a coat or dress goes down to about `knee`). */
    waist: 1040 - 826,
    /** Middle of the chest, where a badge or a bib goes. */
    chest: SHOULDER_Y - BONE * 0.65,
    /** The shoulder joints, `shoulderX × wide` each side. */
    shoulders: SHOULDER_Y,
    shoulderX: TW * 0.42,
    /** The collar, where a tie or bow tie goes. */
    neck: NECK,
    /** Where the head's space starts (with the default `neck` of 60). */
    headAt: NECK + 60,
  },
} as const;

type Look = Required<Omit<Design, "height" | "noseColor" | "shoes">> & { noseColor?: string; height?: number; shoes?: Shoes };

// ---------------------------------------------------------------- materials

let ramp: THREE.DataTexture | null = null;
function celRamp() {
  if (ramp) return ramp;
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = clamp(((i + 0.5) / n - 0.42) / 0.16);
    data.fill(Math.round(255 * lerp(0.64, 1, t * t * (3 - 2 * t))), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  ramp = new THREE.DataTexture(data, n, 1);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

/** The sun, for the sheen: shared by every figure of the world being drawn. */
const SUN = { value: new THREE.Vector3(0.5, 0.8, 0.4) };

const SHEEN = /* glsl */ `
{
  vec3 n = normalize(normal);
  vec3 v = normalize(vViewPosition);
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
  // The violet the card shades its edges with.
  outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.64, 0.47, 0.64), 0.4 * rim);
  // A soft highlight only when shine > 0; matte materials set shine = 0 so no plastic spot appears.
  vec3 l = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), uGloss);
  outgoingLight += vec3(1.0, 0.97, 0.92) * smoothstep(0.55, 0.85, spec) * uShine * 0.3;
  // A fine matte grain, fixed to the body: felt or clay rather than polished plastic.
  float g = grainNoise(vGrain * 0.11) * 0.6 + grainNoise(vGrain * 0.37) * 0.4;
  outgoingLight *= 1.0 + (g - 0.5) * uGrain;
}
`;

const GRAIN = /* glsl */ `
varying vec3 vGrain;
float grainHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float grainNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(grainHash(i), grainHash(i + vec3(1, 0, 0)), f.x), mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x), mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

/** The card's paint: soft cel, the card's violet edge shade and a vinyl sheen. */
export function paint(color: string, o: { map?: THREE.Texture; shine?: number; gloss?: number; grain?: number; cut?: boolean; cutEdge?: number; sticker?: boolean } = {}): THREE.MeshToonMaterial {
  // A sticker is cut out of its picture, not blended: it is drawn with the solid parts and hides behind the nose.
  const m = new THREE.MeshToonMaterial({ color: o.map ? "#ffffff" : color, map: o.map ?? null, gradientMap: celRamp(), alphaTest: o.sticker ? 0.5 : 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSun = SUN;
    sh.uniforms.uShine = { value: o.shine ?? 0 };
    sh.uniforms.uGloss = { value: o.gloss ?? 40 };
    sh.uniforms.uGrain = { value: o.grain ?? 0.11 };
    sh.uniforms.uCutEdge = { value: o.cutEdge ?? 1 };
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", `uniform vec3 uSun; uniform float uShine; uniform float uGloss; uniform float uGrain; uniform float uCutEdge;${GRAIN}${o.cut ? "\nvarying float vCut;" : ""}\nvoid main() {${o.cut ? "\n  if (vCut < 0.0) discard;" : ""}`)
      // The side turned from the sun is already in the cel's shade: a cast shadow there only flickered on and off
      // with the shadow map's depth and drew rings down the back of the head. It comes in as the cel does.
      .replace("void main() {", "float litSide(vec3 n, vec3 l) { return smoothstep(-0.16, 0.16, dot(n, l)); }\nvoid main() {")
      .replace(
        "#include <lights_fragment_begin>",
        THREE.ShaderChunk.lights_fragment_begin
          .replace("? getShadow( directionalShadowMap[ i ]", "? 1.0 - litSide( geometryNormal, directLight.direction ) * ( 1.0 - getShadow( directionalShadowMap[ i ]")
          .replace("vDirectionalShadowCoord[ i ] ) : 1.0;", "vDirectionalShadowCoord[ i ] ) ) : 1.0;"),
      )
      .replace("#include <opaque_fragment>", `${SHEEN}${o.cut ? "\n  outgoingLight = mix(outgoingLight, vec3(0.03, 0.02, 0.035), (1.0 - smoothstep(6.0, 9.0, vCut)) * uCutEdge);" : ""}\n#include <opaque_fragment>`);
    // The grain follows each part's own points, in design units, so it doesn't swim as the figure moves.
    sh.vertexShader = sh.vertexShader.replace(
      "void main() {",
      `varying vec3 vGrain;${o.cut ? "\nattribute float aCut;\nvarying float vCut;" : ""}\nvoid main() {\n  vGrain = position * length(modelMatrix[0].xyz) * 530.0;${o.cut ? "\n  vCut = aCut;" : ""}`,
    );
  };
  m.customProgramCacheKey = () => `nyxs-figure${o.cut ? "-cut" : ""}${o.sticker ? "-s" : ""}`;
  return m;
}

function inkShell(cut = false) {
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  if (cut) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("void main() {", "attribute float aCut;\nvarying float vCut;\nvoid main() {\n  vCut = aCut;");
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", "varying float vCut;\nvoid main() {\n  if (vCut < 0.0) discard;");
    };
    m.customProgramCacheKey = () => "nyxs-figure-ink-cut";
  }
  return m;
}
const INK_SHELL = inkShell();
const ORIGIN: Vec3 = [0, 0, 0];
const UNIT: Vec3 = [1, 1, 1];

/** Draws a mesh and its ink: the same mesh pushed out along its normals, seen from inside. */
export const Inked: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material; ink?: number; cut?: boolean; position?: Vec3; rotation?: Vec3; scale?: Vec3 }> = ({
  geometry, material, ink = INK_W, cut = false, position, rotation, scale,
}) => {
  const shell = useMemo(() => {
    const g = geometry.clone();
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + nor.getX(i) * ink, pos.getY(i) + nor.getY(i) * ink, pos.getZ(i) + nor.getZ(i) * ink);
    return g;
  }, [geometry, ink]);
  const inkMat = useMemo(() => (cut ? inkShell(true) : INK_SHELL), [cut]);
  useEffect(() => () => shell.dispose(), [shell]);
  return (
    // Always explicit: React reuses this element when the parts around it change (a hat for another), and a
    // prop left out is not put back to its default, so the new part kept the old one's place and floated.
    <group position={(position ?? ORIGIN) as [number, number, number]} rotation={(rotation ?? ORIGIN) as [number, number, number]} scale={(scale ?? UNIT) as [number, number, number]}>
      <mesh geometry={geometry} material={material} castShadow receiveShadow />
      <mesh geometry={shell} material={inkMat} />
    </group>
  );
};

/**
 * Ink for flat extruded pieces (ears, tuft): the whole piece grown from its centre. Pushing each face of an
 * extrusion along its normal pulls the faces apart, and the ink shows through in front.
 */
const InkedFlat: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material; ink?: number; position?: Vec3 }> = ({ geometry, material, ink = INK_W, position }) => {
  const { centre, k } = useMemo(() => {
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    const size = b.getSize(new THREE.Vector3());
    return { centre: b.getCenter(new THREE.Vector3()), k: new THREE.Vector3(1 + (2 * ink) / size.x, 1 + (2 * ink) / size.y, 1 + (2 * ink) / Math.max(size.z, 1)) };
  }, [geometry, ink]);
  return (
    <group position={(position ?? ORIGIN) as [number, number, number]}>
      <mesh geometry={geometry} material={material} castShadow receiveShadow />
      <mesh geometry={geometry} material={INK_SHELL} position={[centre.x * (1 - k.x), centre.y * (1 - k.y), centre.z * (1 - k.z)]} scale={[k.x, k.y, k.z]} />
    </group>
  );
};

// ---------------------------------------------------------------- head

/** Points along a cubic. */
function cubic(p0: number[], p1: number[], p2: number[], p3: number[], n: number) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
  });
}

/** The card's skull outline, right half, as (radius, height over the neck) from chin to crown. */
function skullProfile(grow = 0) {
  const w = W / 2;
  const top = -H;
  const a = cubic([0, 14], [w * 0.7, 16], [w * 1.06, -H * 0.06], [w * 1.0, -H * 0.34], 40);
  const b = cubic([w * 1.0, -H * 0.34], [w * 0.95, top * 0.78], [w * 0.66, top], [w * 0.06, top], 40);
  const pts = [...a, ...b.slice(1)].map(([x, y]) => new THREE.Vector2(x, -y));
  pts.push(new THREE.Vector2(0, H));
  pts[0].set(0, -14);
  // A shell over the skull grows along the profile's normal. Grown only sideways, the top came to a cone as
  // tall as the shell was thick (a helmet's 24 units made a point on it).
  const out = pts.map((p, i) => {
    const t = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
    return p.clone().addScaledVector(new THREE.Vector2(t.y, -t.x), grow);
  });
  return out.map((p) => p.setX(Math.max(0.001, p.x)));
}

let skullRows: THREE.Vector2[] | null = null;
/** How far in front of its middle the skin of the head is at (x, y), head space; 0 off its sides. */
export function headFront(x: number, y: number) {
  const pts = (skullRows ??= skullProfile());
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if ((y - a.y) * (y - b.y) > 0 || a.y === b.y) continue;
    const r = lerp(a.x, b.x, (y - a.y) / (b.y - a.y));
    return DEPTH * Math.sqrt(Math.max(0, r * r - x * x));
  }
  return 0;
}

function skullGeometry(grow = 0, phiStart = Math.PI, phiLength = Math.PI * 2, segments = 96) {
  const g = new THREE.LatheGeometry(skullProfile(grow), segments, phiStart, phiLength);
  g.scale(1, 1, DEPTH);
  return weldNormals(g);
}

/**
 * Normals averaged over vertices that share a place. A turned shape has its first and last column on the same
 * line with normals of their own: the ink shell pulled apart there and drew a seam down the back.
 */
function weldNormals(g: THREE.BufferGeometry) {
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const sums = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = sums.get(k) ?? new THREE.Vector3();
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
    sums.set(k, v);
  }
  for (let i = 0; i < pos.count; i++) {
    const v = sums.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  nor.needsUpdate = true;
  return g;
}

/** Where a face texture lands: the canvas covers this box of head units, seen from the front. */
const FACE_BOX = { x0: -W * 0.75, x1: W * 0.75, y0: -H * 1.25, y1: H * 0.25 };
const faceUV = (x: number, yUp: number): [number, number] => [(x - FACE_BOX.x0) / (FACE_BOX.x1 - FACE_BOX.x0), 1 - (-yUp - FACE_BOX.y0) / (FACE_BOX.y1 - FACE_BOX.y0)];

/** A piece of the head's front a hair over the skin, with its texture seen straight on: the face decal. */
function faceDecal() {
  const g = skullGeometry(1.2, -1.3, 2.6, 64);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = faceUV(pos.getX(i), pos.getY(i));
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Height (over the neck) where the hair ends, from the front's fringe round to the nape. */
function hairLine(s: Look) {
  const w = W / 2;
  const fringe = -H * 0.74;
  // The card's fringe as a polyline of (x, height).
  const quad = (p0: number[], p1: number[], p2: number[], n = 20) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return [0, 1].map((k) => (1 - t) * (1 - t) * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k]);
    });
  const spiky = Array.from({ length: 7 }, (_, i) => [lerp(w * 0.94, -w * 0.94, i / 6), i % 2 === 0 ? fringe + 60 : fringe - 10]);
  const curly: number[][] = [];
  let px = w * 0.95;
  let py = -H * 0.42;
  for (let i = 1; i <= 5; i++) {
    const x = lerp(w * 0.95, -w * 0.95, i / 5);
    curly.push(...quad([px, py], [(px + x) / 2, fringe + 70 + (i % 2) * 14], [x, fringe + 8], 12));
    px = x;
    py = fringe + 8;
  }
  const edge = s.hair === "spiky"
    ? [[w * 1.0, -H * 0.45], ...spiky, [-w * 1.0, -H * 0.45]]
    : s.hair === "curly"
    ? [...curly, [-w * 1.0, -H * 0.45]]
    : s.hair === "short" || s.hair === "bun"
    ? [...quad([w * 0.98, -H * 0.5], [w * 0.8, fringe + 6], [w * 0.34, fringe + 4]), ...quad([w * 0.34, fringe + 4], [-w * 0.2, fringe - 22], [-w * 0.5, fringe + 32]), ...quad([-w * 0.5, fringe + 32], [-w * 0.8, fringe + 26], [-w * 0.96, -H * 0.5])]
    : [...quad([w * 0.98, -H * 0.5], [w * 0.84, fringe + 40], [w * 0.1, fringe - 18]), ...quad([w * 0.1, fringe - 18], [-w * 0.1, fringe + 26], [-w * 0.62, fringe + 50]), ...quad([-w * 0.62, fringe + 50], [-w * 0.9, fringe + 50], [-w * 0.98, -H * 0.4])];
  const pts = edge.map(([x, y]) => [x, -y]).sort((a, b) => a[0] - b[0]);
  const front = (x: number) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (x - pts[i - 1][0]) / Math.max(1e-6, pts[i][0] - pts[i - 1][0]));
    return pts[pts.length - 1][1];
  };
  const side = H * 0.5;
  const back = H * 0.16;
  const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  return (x: number, z: number) => {
    const a = Math.abs(Math.atan2(x, z / DEPTH));
    return lerp(lerp(front(x), side, smooth(0.8, 1.45, a)), back, smooth(1.7, 2.6, a));
  };
}

/** The hair as one shell over the skull, cut where the card's hair ends: no halves, no seam. */
function hairGeometry(s: Look) {
  const g = skullGeometry(10, Math.PI, Math.PI * 2, 128);
  const line = hairLine(s);
  const pos = g.attributes.position;
  const cut = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) cut[i] = pos.getY(i) - line(pos.getX(i), pos.getZ(i));
  g.setAttribute("aCut", new THREE.BufferAttribute(cut, 1));
  return g;
}

const svgShapes = new Map<string, THREE.Shape[]>();
function pathShapes(d: string) {
  let s = svgShapes.get(d);
  if (!s) {
    const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`);
    s = data.paths.flatMap((p) => SVGLoader.createShapes(p));
    svgShapes.set(d, s);
  }
  return s;
}

/** A card path (absolute M, L, Q, C commands only) with its x and/or y negated: y-down to y-up, or the other side. */
function flipPath(d: string, fx: number, fy: number) {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (n) => String(Number(n) * (i++ % 2 === 0 ? fx : fy)));
}

function tuftPath(): string {
  const top = -H;
  return `M-60 ${top + 22} Q-64 ${top - 44} -4 ${top - 66} Q-16 ${top - 36} 8 ${top - 32} Q44 ${top - 74} 82 ${top - 40} Q52 ${top - 34} 66 ${top + 22} Q0 ${top + 52} -60 ${top + 22} Z`;
}

const EAR = "M-16 -30C-4 -52 34 -46 33 -14C32 6 20 12 17 24C14 42 -8 44 -15 26Z";
const EAR_IN = "M-18 -18C-4 -34 20 -32 20 -13C19 3 4 2 5 14C0 20 -12 18 -18 12Z";

/** A card path made solid, centred on its depth, rounded at its edges. */
function solid(shapes: THREE.Shape[], depth: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 6, curveSegments: 24 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- painted parts

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const c = cv.getContext("2d")!;
  draw(c);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Into head units on the face canvas. */
function onFace(c: CanvasRenderingContext2D, size: number) {
  const k = size / (FACE_BOX.x1 - FACE_BOX.x0);
  c.setTransform(k, 0, 0, k, -FACE_BOX.x0 * k, -FACE_BOX.y0 * k);
}

const ell = (c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0) => {
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
};

/** Eyes, brows, mouth and blush as the card draws them from the front (puppet.ts `features`). */
function drawFace(c: CanvasRenderingContext2D, s: Look, f: Face, gaze: readonly [number, number], mouth = true) {
  const ey = -H * 0.47;
  if (s.beard === "full" || s.beard === "stubble") {
    // Round the lower face, from cheek to cheek (puppet.ts `head`).
    const w = W / 2;
    c.fillStyle = s.beard === "full" ? s.hairColor : shade(s.skin, -0.2);
    c.beginPath();
    c.moveTo(-W, -H * 0.34);
    c.quadraticCurveTo(-w * 0.7, -H * 0.27, -w * 0.46, -H * 0.27);
    c.quadraticCurveTo(0, -H * 0.36, w * 0.46, -H * 0.27);
    c.quadraticCurveTo(w * 0.7, -H * 0.27, W, -H * 0.34);
    c.lineTo(W, 60);
    c.lineTo(-W, 60);
    c.closePath();
    c.fill();
  }
  const gap = W * 0.205;
  const edge = W * 0.4;
  c.lineCap = c.lineJoin = "round";
  if (f.blush > 0.05 && s.beard !== "full") {
    // Over a patch of skin, so the decal stays opaque where it paints.
    for (const k of [-1, 1]) {
      ell(c, k * gap * 1.75, -H * 0.24, 34, 22);
      c.fillStyle = s.beard === "stubble" ? shade(s.skin, -0.2) : s.skin;
      c.fill();
      c.fillStyle = `rgba(232,72,84,${0.36 * Math.min(1, f.blush + 0.2)})`;
      c.fill();
    }
  }
  for (const k of [-1, 1]) {
    const ex = k * gap;
    const rx = Math.min(33 * f.eye * s.headSize, gap * 0.96);
    const ry = 41 * f.eye * s.headSize;
    if (f.out > 0.5) {
      c.strokeStyle = INK; c.lineWidth = 12;
      c.beginPath(); c.moveTo(ex - 24, ey - 24); c.lineTo(ex + 24, ey + 24); c.moveTo(ex + 24, ey - 24); c.lineTo(ex - 24, ey + 24); c.stroke();
    } else if (f.arcs > 0.5 || f.eyeOpen < 0.1) {
      const up = f.arcs > 0.5 ? -1 : 0.7;
      c.strokeStyle = INK; c.lineWidth = 11;
      c.beginPath(); c.moveTo(ex - rx, ey + 8); c.lineTo(ex, ey + 8 + up * 46); c.lineTo(ex + rx, ey + 8); c.stroke();
    } else {
      const open = clamp(f.eyeOpen, 0.1, 1.2);
      ell(c, ex, ey, rx, ry);
      c.fillStyle = "#fffdf6"; c.fill();
      c.save(); c.clip();
      const px = ex + gaze[0] * 0.42 * rx;
      const py = ey + gaze[1] * 0.4 * ry + 4;
      c.fillStyle = INK; ell(c, px, py, 18.5 * f.pupil, 23 * f.pupil); c.fill();
      c.fillStyle = "#fffdf6"; ell(c, px + 6 * f.pupil, py - 9 * f.pupil, 5.5 * f.pupil, 6.5 * f.pupil); c.fill();
      if (open < 0.95) {
        const lid = ey - ry + (1 - open) * ry * 1.7;
        c.fillStyle = shade(s.skin, -0.12); c.fillRect(ex - rx - 10, ey - ry - 20, rx * 2 + 20, lid - ey + ry + 20);
        c.fillStyle = INK; c.fillRect(ex - rx - 10, lid - 5, rx * 2 + 20, 10);
      }
      c.restore();
      c.strokeStyle = INK; c.lineWidth = 8; ell(c, ex, ey, rx, ry); c.stroke();
    }
    const y = ey - ry - 22 - f.brow * 26 + Math.max(0, f.browTilt) * 12;
    const inner = f.browTilt * 20;
    const yl = k < 0 ? y - inner : y + inner;
    const yr = k < 0 ? y + inner : y - inner;
    c.strokeStyle = s.hair === "none" || s.hair === "bald" ? INK : shade(s.hairColor, -0.45);
    c.lineWidth = 15;
    const xl = Math.max(-edge, ex - 36);
    const xr = Math.min(edge, ex + 36);
    c.beginPath(); c.moveTo(xl, yl); c.quadraticCurveTo((xl + xr) / 2, y - 14, xr, yr); c.stroke();
  }
  if (!mouth) return;
  // Mouth.
  const my = -H * 0.135;
  const mw = W * 0.3 * (0.35 + f.mouthWidth);
  const curve = f.mouth * 34;
  c.strokeStyle = INK;
  if (f.mouthOpen < 0.07) {
    c.lineWidth = 10;
    c.beginPath(); c.moveTo(-mw / 2, my - curve * 0.5); c.lineTo(0, my + curve); c.lineTo(mw / 2, my - curve * 0.5); c.stroke();
    return;
  }
  const open = f.mouthOpen * 66;
  const smile = Math.max(0, curve);
  const lx = -mw / 2, rx = mw / 2, ly = my - curve * 0.4;
  const m = new Path2D();
  m.moveTo(lx, ly);
  m.quadraticCurveTo(0, my - open * 0.5 * (1 - Math.max(0, f.mouth)) + curve * 0.35, rx, ly);
  m.bezierCurveTo(rx + 8, my + open * 0.6, mw * 0.3, my + open + smile * 0.3, 0, my + open + smile * 0.3);
  m.bezierCurveTo(-mw * 0.3, my + open + smile * 0.3, lx - 8, my + open * 0.6, lx, ly);
  m.closePath();
  c.fillStyle = "#6a1f38"; c.fill(m);
  c.save(); c.clip(m);
  c.fillStyle = "#ef6a72"; ell(c, 0, my + open + 8, mw * 0.36, open * 0.46); c.fill();
  if (f.teeth > 0.4) {
    const gum = my + open * 0.04 + curve * 0.12;
    c.fillStyle = "#fffdf6"; c.fillRect(-mw, my - open - 20, mw * 2, gum - my + open + 20);
    c.fillStyle = INK; c.fillRect(-mw, gum, mw * 2, 5);
  }
  c.restore();
  c.lineWidth = 8; c.stroke(m);
}

// ---------------------------------------------------------------- limbs

/** Where a limb points in the figure's own space: down, `out` to its side, `swing` forwards. */
function along(k: number, out: number, swing: number) {
  const a = rad(out);
  const s = rad(swing);
  return new THREE.Vector3(k * Math.sin(a), -Math.cos(a) * Math.cos(s), Math.cos(a) * Math.sin(s)).normalize();
}

/** One limb as one smooth bent tube through its joints: no balls, no cuts, so no seam of ink. */
function limbGeometry(points: THREE.Vector3[], r: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5);
  return new THREE.TubeGeometry(curve, 40, r, 24, false);
}

/**
 * An arm as one closed piece from a round shoulder cap to the sleeve end: no separate shoulder ball
 * or cuff ring, so no seam of ink crosses the upper arm or the wrist.
 */
function armGeometry(points: THREE.Vector3[], r: number, shoulderR: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5);
  const SEGS = 44;
  const RAD = 28;
  const CAP = 6;
  // Parallel-transport orthonormal frame with N x B = T so winding stays outward everywhere.
  const pts: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i <= SEGS; i++) {
    const u = i / SEGS;
    pts.push(curve.getPointAt(u));
    tangents.push(curve.getTangentAt(u).normalize());
  }
  const ref = Math.abs(tangents[0].z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  let nCur = new THREE.Vector3().crossVectors(ref, tangents[0]).normalize();
  const normals: THREE.Vector3[] = [nCur.clone()];
  const binormals: THREE.Vector3[] = [new THREE.Vector3().crossVectors(tangents[0], nCur).normalize()];
  for (let i = 1; i <= SEGS; i++) {
    const axis = new THREE.Vector3().crossVectors(tangents[i - 1], tangents[i]);
    if (axis.lengthSq() > 1e-10) {
      const ang = Math.acos(clamp(tangents[i - 1].dot(tangents[i]), -1, 1));
      nCur = nCur.clone().applyAxisAngle(axis.normalize(), ang).normalize();
    }
    normals.push(nCur.clone());
    binormals.push(new THREE.Vector3().crossVectors(tangents[i], nCur).normalize());
  }

  const rings: { c: THREE.Vector3; n: THREE.Vector3; b: THREE.Vector3; r: number }[] = [];
  // Smooth hemispherical cap closing behind the shoulder.
  for (let i = 0; i < CAP; i++) {
    const a = (i / CAP) * (Math.PI / 2);
    const rr = Math.max(0.001, Math.sin(a) * shoulderR);
    const back = Math.cos(a) * shoulderR * 0.55;
    rings.push({ c: pts[0].clone().addScaledVector(tangents[0], -back), n: normals[0], b: binormals[0], r: rr });
  }
  for (let i = 0; i <= SEGS; i++) {
    const u = i / SEGS;
    const blend = smooth(clamp(u / 0.24));
    const end = smooth(clamp((u - 0.93) / 0.07));
    const rr = lerp(shoulderR, r, blend) * lerp(1, 0.72, end);
    rings.push({ c: pts[i], n: normals[i], b: binormals[i], r: rr });
  }
  rings.push({ c: pts[SEGS].clone().addScaledVector(tangents[SEGS], 4), n: normals[SEGS], b: binormals[SEGS], r: 0.001 });

  const pos: number[] = [];
  for (const ring of rings) {
    for (let j = 0; j < RAD; j++) {
      const a = (j / RAD) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pos.push(
        ring.c.x + (ring.n.x * ca + ring.b.x * sa) * ring.r,
        ring.c.y + (ring.n.y * ca + ring.b.y * sa) * ring.r,
        ring.c.z + (ring.n.z * ca + ring.b.z * sa) * ring.r,
      );
    }
  }
  const idx: number[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < RAD; j++) {
      const a = i * RAD + j;
      const b = i * RAD + ((j + 1) % RAD);
      idx.push(a, b, a + RAD, b, b + RAD, a + RAD);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return weldNormals(g);
}

const Limb3: React.FC<{ points: THREE.Vector3[]; r: number; material: THREE.Material }> = ({ points, r, material }) => {
  const key = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`).join("|");
  const g = useMemo(() => limbGeometry(points, r), [key, r]);
  useEffect(() => () => g.dispose(), [g]);
  return <Inked geometry={g} material={material} />;
};

const Arm3: React.FC<{ points: THREE.Vector3[]; r: number; shoulderR: number; material: THREE.Material }> = ({ points, r, shoulderR, material }) => {
  const key = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`).join("|");
  const g = useMemo(() => armGeometry(points, r, shoulderR), [key, r, shoulderR]);
  useEffect(() => () => g.dispose(), [g]);
  return <Inked geometry={g} material={material} />;
};

/** Thigh and shin, for a leg sent to its foot: a little shorter than the drawn bones, so it stands nearly straight. */
const IK_BONE = 96;

/**
 * Inverse kinematics for a 3D arm of two bones (`len1`, `len2`) from shoulder `a` to wrist `target`,
 * with the elbow guided towards `pole` so it never folds into the chest or flips upside-down.
 */
function solveArmIK(a: THREE.Vector3, target: THREE.Vector3, len1: number, len2: number, pole: THREE.Vector3) {
  const to = target.clone().sub(a);
  const maxReach = (len1 + len2) * 0.996;
  const minReach = Math.abs(len1 - len2) + 8;
  const d = clamp(to.length(), minReach, maxReach);
  const dir = to.lengthSq() > 1e-6 ? to.clone().normalize() : new THREE.Vector3(0, -1, 0);
  const w = a.clone().addScaledVector(dir, d);
  const cosA = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const alongD = len1 * cosA;
  const perpD = Math.sqrt(Math.max(0, len1 * len1 - alongD * alongD));
  // The pole is a point: the elbow bends towards it as seen from the shoulder. Taken as a direction from the
  // origin, its height (~400 units) won and every elbow went up and out.
  const rel = pole.clone().sub(a);
  const bendDir = rel.addScaledVector(dir, -rel.dot(dir));
  if (bendDir.lengthSq() < 1e-6) bendDir.set(0, -1, 0.3).addScaledVector(dir, -dir.y);
  bendDir.normalize();
  const e = a.clone().addScaledVector(dir, alongD).addScaledVector(bendDir, perpD);
  const forearmDir = w.clone().sub(e).normalize();
  return { a, e, w, dir: forearmDir };
}

function namedPose(x: PoseName | Partial<Pose>, frame: number): Pose {
  if (x === "walk") return walkPose((frame / 24) % 1, 1);
  if (x === "run") return walkPose((frame / 16) % 1, 1.7);
  if (typeof x === "string") return POSES[x as keyof typeof POSES] ?? POSES.stand;
  return { ...POSES.stand, ...x };
}

/**
 * Resolves a pose configuration (name, partial pose, or keyframe sequence with smooth transitions).
 */
function resolvePoseAt(pose: FigureProps["pose"], frame: number): Pose {
  if (!pose) return POSES.stand;
  if (!Array.isArray(pose)) return namedPose(pose as PoseName | Partial<Pose>, frame);
  const { key, prev, since } = keyAt(pose as readonly PoseKey[], frame);
  const to = namedPose(key.pose, frame);
  if (!prev || since < 0) return to;
  const t = clamp((since + 1) / (key.over ?? 8));
  return mixPose(namedPose(prev.pose, frame), to, t >= 1 ? 1 : smoother(t) + Math.sin(t * Math.PI) * 0.12 * t);
}

/**
 * Resolves a face expression (name, partial face, or keyframe sequence with smooth transitions).
 */
function resolveFaceAt(exp: FigureProps["expression"], frame: number): Face {
  const of = (x: Expression | Partial<Face>): Face =>
    typeof x === "string" ? (EXPRESSIONS[x] ?? EXPRESSIONS.neutral) : { ...EXPRESSIONS.neutral, ...x };
  if (!exp) return EXPRESSIONS.neutral;
  if (!Array.isArray(exp)) return of(exp as Expression | Partial<Face>);
  const { key, prev, since } = keyAt(exp as readonly ExpressionKey[], frame);
  return prev && since >= 0 ? mixFace(of(prev.expression), of(key.expression), smoother((since + 1) / 5)) : of(key.expression);
}

type MeasuredHeld = {
  tex: THREE.CanvasTexture;
  edgeGeo: THREE.BufferGeometry;
  grip: Grip | Big | null;
  span: number;
};

/**
 * Measured drawings, a few ways each: the hand asks with its own grip and the body with its base one, and with a
 * single slot each call threw the other's away, so a held map was drawn, read pixel by pixel and sent to the card
 * again at every frame (agloe, 2026-12-09).
 */
const HELD_CACHE = new WeakMap<Held["draw"], Map<string, MeasuredHeld>>();
const HELD_WAYS = 8;

/**
 * Renders a `Held` item's 2D drawing into a high-res canvas, measures its pixel silhouette with `gripOfDrawing`
 * (exactly as `puppet.ts` does), and builds a thin 3D rim geometry around its alpha contour so it has solid volume from all angles.
 */
function measureHeld(h: Held, at: HeldAt): MeasuredHeld {
  const key = `${at.other.x.toFixed(1)},${at.other.y.toFixed(1)}|${at.angle.toFixed(2)}|${h.grip ?? ""}|${h.into ?? ""}|${h.span ?? ""}|${h.reach ?? ""}`;
  let ways = HELD_CACHE.get(h.draw);
  const cached = ways?.get(key);
  if (cached) return cached;

  const S = 512;
  const span = 520; // design units covered by the canvas (-260..260)
  const pxPerUnit = S / span;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext("2d")!;
  c.save();
  c.translate(S / 2, S / 2);
  c.scale(pxPerUnit, pxPerUnit);
  h.draw(c, at);
  c.restore();

  const elbow: P = { x: (h.hand === "L" ? -1 : 1) * 40, y: -80 };
  const grip = gripOfDrawing((gc) => {
    gc.save();
    h.draw(gc, at);
    gc.restore();
  }, elbow);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;

  const edgeGeo = edgeGeometry(canvas, [-span / 2, -span / 2, span, span], 14);
  const val: MeasuredHeld = { tex, edgeGeo, grip, span };
  if (!ways) HELD_CACHE.set(h.draw, (ways = new Map()));
  ways.set(key, val);
  // The oldest way goes; its picture stays with whoever still draws it.
  if (ways.size > HELD_WAYS) ways.delete(ways.keys().next().value!);
  return val;
}

/** One of `PROPS`, or an object of one's own (`Held.object`) in the same terms. */
type CarryEntry = {
  grasp: Graspable;
  graspL?: Graspable;
  model: React.ReactNode;
  carry: string;
  aim?: OwnWay["aim"];
  lip: { top: number; out: number; tilt: number } | null;
};

/** An object held its own way, as `PROPS` has it. */
type OwnWay = {
  grasp: Graspable;
  graspL?: Graspable;
  model: React.ReactNode;
  carry: "overhead" | "aim" | "pull";
  /** "aim": where the palm is (x away from the middle, design units), how far it points down and in (radians). */
  aim?: { at: readonly [number, number, number]; pitch: number; yaw: number };
};
const CARRIED_OWN_WAY = new Set<string>(["overhead", "aim", "pull"]);

/**
 * Where an object held its own way goes in the body's space for hand `k`, and the elbow's pole.
 * "overhead": upright, the fist before the shoulder, the forearm up (an umbrella over the head), leaning in
 * a little over the head. "aim": pointing ahead from the palm, down by `pitch` and in by `yaw` (a pan held
 * level, a knife and fork at the table, a torch). "pull": leaning back behind the hanging hand by
 * `SUITCASE.tilt`, its wheels on the ground.
 */
function placeCarried(prop: OwnWay, k: 1 | -1, o: { shoulderX: number; going: { on: number; phase: number } | null; reach: number; palmDist: number }) {
  const grip = gripOn(k < 0 && prop.graspL ? prop.graspL : prop.grasp, k);
  const handInObj = new THREE.Vector3().setFromMatrixPosition(grip.hand);
  const bob = o.going ? o.going.on * 3 * Math.sin(o.going.phase * Math.PI * 4) : 0;
  let turn: THREE.Quaternion;
  let palm: THREE.Vector3;
  let pole: THREE.Vector3;
  if (prop.carry === "overhead") {
    turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * 0.2);
    palm = new THREE.Vector3(k * (o.shoulderX + 38), SHOULDER_Y - 22 + bob, 78);
    pole = new THREE.Vector3(k * 55, -110, 10);
  } else if (prop.carry === "aim") {
    const a = prop.aim!;
    turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(a.pitch, -k * a.yaw, 0, "YXZ"));
    palm = new THREE.Vector3(k * a.at[0], a.at[1] + bob * 0.5, a.at[2]);
    pole = new THREE.Vector3(k * 45, -100, -45);
  } else {
    const swing = o.going ? o.going.on * 0.05 * Math.sin(o.going.phase * Math.PI * 2) : 0;
    turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(SUITCASE.tilt, swing, 0));
    palm = new THREE.Vector3(k * (o.shoulderX + 22), SHOULDER_Y - o.reach * 0.92 - o.palmDist, -34);
    pole = new THREE.Vector3(k * 20, -60, 60);
  }
  const at = palm.sub(handInObj.applyQuaternion(turn));
  if (prop.carry === "pull") {
    // Down or up to where its lower wheel stands on the ground.
    const low = Math.min(...([1, -1] as const).map((s) => suitcaseWheel(s).applyQuaternion(turn).y)) - SUITCASE.wheelR;
    at.y = -low;
  }
  return { at, turn, pole };
}

/**
 * Each 3D object a hand can take: what it is in `grasp.ts`, its model and how it is carried. They are
 * all real (propsreal.tsx, carryreal.tsx), whatever the world; `Lit` lights them where it has no sky. "front": at
 * the waist, the forearm forward, and to the lips with `to` (a drink). "hang": from a hanging arm.
 * "read": held up before the chest, its front turned to the eyes.
 */
const PROPS = {
  mug: { grasp: MUG_GRASP, model: <Lit><RealMug /></Lit>, carry: "front", lip: DRINK_LIP.mug },
  glass: { grasp: GLASS_GRASP, model: <Lit><RealGlass /></Lit>, carry: "front", lip: DRINK_LIP.glass },
  bottle: { grasp: BOTTLE_GRASP, model: <Lit><RealBottle /></Lit>, carry: "front", lip: DRINK_LIP.bottle },
  can: { grasp: CAN_GRASP, model: <Lit><RealCan /></Lit>, carry: "front", lip: DRINK_LIP.can },
  waterBottle: { grasp: WATER_BOTTLE_GRASP, model: <Lit><RealWaterBottle /></Lit>, carry: "front", lip: DRINK_LIP.waterBottle },
  thermos: { grasp: THERMOS_GRASP, model: <Lit><RealThermos /></Lit>, carry: "front", lip: DRINK_LIP.thermos },
  coffeeCup: { grasp: COFFEE_CUP_GRASP, model: <Lit><RealCoffeeCup /></Lit>, carry: "front", lip: DRINK_LIP.coffeeCup },
  bouquet: { grasp: BOUQUET_GRASP, model: <Lit><RealBouquet /></Lit>, carry: "front", lip: null },
  hammer: { grasp: HAMMER_GRASP, model: <Lit><RealHammer /></Lit>, carry: "front", lip: null },
  briefcase: { grasp: BRIEFCASE_GRASP, model: <Lit><RealBriefcase /></Lit>, carry: "hang", lip: null },
  handbag: { grasp: HANDBAG_GRASP, model: <Lit><RealHandbag /></Lit>, carry: "hang", lip: null },
  phone: { grasp: PHONE_GRASP, model: <Lit><RealPhone /></Lit>, carry: "read", lip: null },
  book: { grasp: BOOK_GRASP, model: <Lit><RealBook /></Lit>, carry: "read", lip: null },
  tablet: { grasp: TABLET_GRASP, model: <Lit><RealTablet /></Lit>, carry: "read", lip: null },
  remote: { grasp: REMOTE_GRASP, model: <Lit><RealRemote /></Lit>, carry: "read", lip: null },
  letter: { grasp: LETTER_GRASP, model: <Lit><RealLetter /></Lit>, carry: "read", lip: null },
  umbrellaClosed: { grasp: UMBRELLA_CLOSED_GRASP, model: <Lit><RealUmbrellaClosed /></Lit>, carry: "hang", lip: null },
  // Held in ways of their own (see `placeCarried`). Not turned round for the left hand: it takes the mirrored grab.
  umbrella: { grasp: UMBRELLA_GRASP, graspL: leftOf(UMBRELLA_GRASP), model: <Lit><RealUmbrella /></Lit>, carry: "overhead", lip: null },
  pan: { grasp: PAN_GRASP, graspL: leftOf(PAN_GRASP), model: <Lit><RealPan /></Lit>, carry: "aim", aim: { at: [96, 335, 140], pitch: 0, yaw: 0.05 }, lip: null },
  knife: { grasp: KNIFE_GRASP, graspL: leftOf(KNIFE_GRASP), model: <Lit><RealKnife /></Lit>, carry: "aim", aim: { at: [58, 395, 172], pitch: 0.65, yaw: 0.45 }, lip: null },
  fork: { grasp: FORK_GRASP, graspL: leftOf(FORK_GRASP), model: <Lit><RealFork /></Lit>, carry: "aim", aim: { at: [58, 395, 172], pitch: 0.65, yaw: 0.45 }, lip: null },
  flashlight: { grasp: FLASHLIGHT_GRASP, graspL: leftOf(FLASHLIGHT_GRASP), model: <Lit><RealFlashlight /></Lit>, carry: "aim", aim: { at: [70, 372, 128], pitch: 0.1, yaw: 0 }, lip: null },
  suitcase: { grasp: SUITCASE_GRASP, model: <Lit><RealSuitcase /></Lit>, carry: "pull", lip: null },
} as const;

/**
 * Things taken with both hands: placed once, each hand from its own grab surface. "read": held up before
 * the chest, its front turned to the eyes. "carry": before the belly, level.
 */
const BOTH = {
  newspaper: { grasp: NEWSPAPER_GRASP, model: <Lit><RealNewspaper /></Lit>, carry: "read" },
  box: { grasp: BOX_GRASP, model: <Lit><RealBox /></Lit>, carry: "carry" },
} as const;

export type PropKind = keyof typeof PROPS | keyof typeof BOTH;
/** How far below each object's own middle its base is, in design units: it stands on that. */
const PROP_BASE: Record<PropKind, number> = {
  mug: MUG.bottom,
  glass: GLASS.bottom,
  bottle: BOTTLE.bottom,
  can: -CAN.half,
  briefcase: BRIEFCASE.top - BRIEFCASE.half.y * 2,
  phone: -PHONE.half.y,
  book: -BOOK.half.y,
  newspaper: -NEWSPAPER.half.y,
  box: -BOX.half.y,
  waterBottle: WATER_BOTTLE.bottom,
  thermos: THERMOS.bottom,
  coffeeCup: COFFEE_CUP.bottom,
  tablet: -TABLET.half.y,
  handbag: HANDBAG.top - HANDBAG.half.y * 2,
  // These lie on the table: their base once laid down (`PROP_LIE`).
  remote: -REMOTE.half.z,
  letter: -LETTER.half.z,
  bouquet: -25.6,
  hammer: -HAMMER.head.half.x,
  umbrellaClosed: -(UMBRELLA_CLOSED.furl + 2),
  umbrella: -81,
  pan: PAN_CENTRE.y - PAN.depth / 2,
  knife: -3,
  fork: -2,
  flashlight: -FLASHLIGHT.rHead,
  suitcase: suitcaseWheel(1).y - SUITCASE.wheelR,
};
/** How the ones that can't stand are laid on a table: turned about x or z, radians. */
const PROP_LIE: Partial<Record<PropKind, Vec3>> = {
  remote: [-Math.PI / 2, 0, 0],
  letter: [-Math.PI / 2, 0, 0],
  // On its side, the stems' end and the paper's rim both on the table.
  bouquet: [0, 0, 1.36],
  hammer: [0, 0, Math.PI / 2],
  umbrellaClosed: [0, 0, Math.PI / 2],
  // The knife on its side, the fork on its back, both flat on the table.
  knife: [0, 0, Math.PI / 2],
};

/**
 * One of the objects the figures take, on its own: standing on its base at `position` (a table, the
 * floor), at the size it has in a figure's hand. `size` scales it with the figure it belongs with.
 */
export const Prop: React.FC<{ kind: PropKind; position?: Vec3; turn?: number; size?: number }> = ({ kind, position = [0, 0, 0], turn = 0, size = 1 }) => {
  const root = React.useRef<THREE.Group>(null);
  // It carries its own ink, as the figures do.
  useFrame(() => root.current?.traverse((o) => o.layers.set(NO_INK)), -9);
  const model = kind in PROPS ? PROPS[kind as keyof typeof PROPS].model : BOTH[kind as keyof typeof BOTH].model;
  return (
    <group ref={root} position={position as [number, number, number]} rotation-y={rad(turn)} scale={(1.7 / 900) * size}>
      <group position-y={-PROP_BASE[kind]}>
        <group rotation={(PROP_LIE[kind] ?? ORIGIN) as [number, number, number]}>{model}</group>
      </group>
    </group>
  );
};

/** Renders a held object in 3D at the hand's grip point, with both lit faces and a solid 3D rim. */
const HeldPiece: React.FC<{
  item: Held;
  at: HeldAt;
  worldAt: THREE.Vector3;
  rotZ?: number;
  rotY?: number;
  rotX?: number;
  edgeMat: THREE.Material;
}> = ({ item, at, worldAt, rotZ = 0, rotY = 0, rotX = 0, edgeMat }) => {
  const measured = useMemo(
    () => measureHeld(item, at),
    [item, Math.round(at.other.x), Math.round(at.other.y), Math.round(at.angle * 10), Math.round((item.reach ?? 1) * 20)],
  );
  const faceMat = useMemo(() => {
    const m = paint("#ffffff", { map: measured.tex, sticker: true, grain: 0.06 });
    m.side = THREE.DoubleSide;
    return m;
  }, [measured.tex]);
  useEffect(() => () => faceMat.dispose(), [faceMat]);
  const planeGeo = useMemo(() => new THREE.PlaneGeometry(measured.span, measured.span), [measured.span]);
  useEffect(() => () => planeGeo.dispose(), [planeGeo]);

  return (
    <group position={[worldAt.x, worldAt.y, worldAt.z]} rotation={[rotX, rotY, rotZ]}>
      <mesh geometry={planeGeo} material={faceMat} position-z={7.2} castShadow receiveShadow />
      <mesh geometry={planeGeo} material={faceMat} position-z={-7.2} castShadow receiveShadow />
      <mesh geometry={measured.edgeGeo} material={edgeMat} castShadow receiveShadow />
    </group>
  );
};


/**
 * A leg from a hip at (`x`, `hipY`) to an ankle: the knee found where two bones of `IK_BONE` meet, bent forwards.
 * Too far for the leg, the ankle is brought in along the line to it.
 */
function reachLeg(x: number, hipY: number, ankle: THREE.Vector3, tilt: number, hipZ = 0) {
  const hip = new THREE.Vector3(x, hipY, hipZ);
  const to = ankle.clone().sub(hip);
  const d = Math.min(to.length(), 2 * IK_BONE * 0.999);
  const dir = to.normalize();
  const f = hip.clone().addScaledVector(dir, d);
  const forward = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
  const kn = hip.clone().addScaledVector(dir, d / 2).addScaledVector(forward, Math.sqrt(Math.max(0, IK_BONE * IK_BONE - (d / 2) ** 2)));
  return { h: new THREE.Vector3(x, hipY + 30, hipZ), kn, f, tilt };
}

type LegJoints = { h: THREE.Vector3; kn: THREE.Vector3; f: THREE.Vector3; tilt: number };

/**
 * Standing legs when one foot is off the ground: lifted by `legL`/`legR` or set down on something by
 * `plantL`/`plantR` (metres, turned to design units by `unit`). The other foot stays where it stands and the hips
 * go over it as far as the lifted one is up; a foot raised far in front leans the body back, one behind leans it
 * forward. With both feet down (or sitting, or in the air) the legs are left as they hang.
 */
function standLegs(hanging: LegJoints[], p: Pose, tw: number, lift: number, unit: number, sit: number) {
  const none = { legs: hanging, shift: 0, lean: 0, hipZ: 0, drop: 0 };
  if (sit > 0.1 || p.bob > 0.05) return none;
  const ks = [-1, 1] as const;
  const plants = [p.plantL, p.plantR];
  const feet = hanging.map((g, i) => {
    const pl = plants[i];
    const on = pl ? clamp(pl.on ?? 1) : 0;
    if (!pl || on <= 0) return { at: g.f, planted: false };
    const spot = new THREE.Vector3(ks[i] * (tw * 0.27 + (pl.out ?? 0) / unit), ANKLE_Y + pl.up / unit + lift, (pl.forward ?? 0) / unit);
    return { at: g.f.clone().lerp(spot, on), planted: true };
  });
  // How much each foot is off the ground: up, or reaching out in front or behind.
  const off = feet.map((f) => clamp((f.at.y - lift - ANKLE_Y) / 50 + Math.abs(f.at.z) / 220));
  if (Math.max(off[0], off[1]) < 0.02) return none;
  // The left foot up sends the hips over the right one (+x), and the other way round.
  const shift = (off[0] - off[1]) * tw * 0.17;
  const free = off[0] > off[1] ? 0 : 1;
  // A foot set down further than the leg reaches (a low plank well in front): the hips go towards it, at most
  // halfway between the feet, and only then down, as in a lunge, so both feet reach their places.
  const reach = 2 * IK_BONE * 0.97;
  const fits = (z: number, y: number) =>
    feet.every((f, i) => new THREE.Vector3(ks[i] * tw * 0.27 + shift, HIP_Y + lift + y, z).distanceTo(f.at) <= reach || (i === free && !f.planted));
  let hipZ = 0;
  let drop = 0;
  if (feet[free].planted && !fits(0, 0)) {
    const toward = feet[free].at.z / 2;
    for (let k = 0; k <= 20 && !fits(hipZ, drop); k++) hipZ = (toward * k) / 20;
    while (!fits(hipZ, drop) && drop > -90) drop -= 4;
  }
  const legs = hanging.map((g, i) => {
    const hipX = ks[i] * tw * 0.27 + shift;
    // The foot that bears the weight stays where it was, its leg nearly straight; the lifted one goes with the
    // hips, or to its spot.
    if (i !== free || feet[i].planted) {
      const r = reachLeg(hipX, HIP_Y + lift + drop, feet[i].at, 0, hipZ);
      if (i !== free) r.kn.lerp(r.h.clone().setY(r.h.y - 30).lerp(r.f, 0.5), 0.6);
      return r;
    }
    const by = new THREE.Vector3(shift, drop, hipZ);
    return { h: g.h.clone().add(by), kn: g.kn.clone().add(by), f: g.f.clone().add(by), tilt: g.tilt };
  });
  const lean = -clamp((feet[free].at.z - hipZ) / 200, -1, 1) * 7 * off[free];
  return { legs, shift, lean, hipZ, drop };
}

/** A point bent out of the straight line from a to b, at the joint: limbs are never straight sticks. */
const bent = (a: THREE.Vector3, j: THREE.Vector3, b: THREE.Vector3) => [a, a.clone().lerp(j, 0.55), j, j.clone().lerp(b, 0.45), b];

const BALL = new THREE.SphereGeometry(1, 48, 32);

// ---------------------------------------------------------------- the figure

export type FigureProps = {
  /** Who it is, for the framing check's report. */
  name?: string;
  design?: Design;
  position?: Vec3;
  /** Samplable path; overrides `position` when non-empty. */
  path?: readonly PathKey[];
  /** Speed (m/s) above which the character breaks into a run. Default `2.6`. */
  runFrom?: number;
  /** Degrees: 0 looks at the usual camera (+z). */
  turn?: number | ((frame: number) => number);
  /** Orientation when `turn` is not given: `"auto"` follows the walk, `"back"` turns away, a number is a yaw in radians. */
  face?: number | "auto" | "back";
  pose?: PoseName | Partial<Pose> | readonly PoseKey[];
  expression?: Expression | Partial<Face> | readonly ExpressionKey[];
  /** `true` = deterministic speech babble; number/function = explicit mouth openness `0..1`. */
  talk?: boolean | number | ((frame: number) => number);
  blink?: boolean;
  gaze?: readonly [number, number];
  /** Whole-body tilt in radians (positive = lean right). */
  tilt?: number;
  seed?: number;
  scale?: number;
  /** Items held in the hands (`heldSheet`, `heldDrink`, or custom `Held`). */
  hold?: readonly Held[];
  /** Accessories worn on the head, torso or hips. */
  wear?: readonly Worn[];
  /** Extra details drawn on the character. */
  extra?: readonly Drawing[];
  /** Height (m) of the seat the character sits on when in a `sit` pose; `0.45` matches `<Chair />`. */
  seat?: number;
  /** Seat anchor `[x, seatSurfaceY, z]` in world space; overrides `position` and `seat` while sitting. */
  seatAt?: Vec3;
  /** Design units of neck shown between the collar and the chin; 0 sits the head on the body, as the card. */
  neck?: number;
  /** Walks from one place to another (then `position` and `turn` are ignored while it does). */
  walk?: Walk;
  /** `false` draws no mouth: someone who talks with something else (a moustache worn with `onHead`). */
  mouth?: boolean;
  /** The torso's outline: `flare` is how wide the hem is against the chest (a bell ~1.4), `shoulders` how wide its top. */
  shape?: { flare?: number; shoulders?: number };
  /**
   * Pieces worn on the head, in its space: design units, origin under the chin, +y up, +z out of the face. Where
   * the eyes, the visor or the crown are: `FIGURE_AT.head`.
   */
  onHead?: React.ReactNode;
  /**
   * Pieces worn on the body, in its space: design units from the soles, the neck at `FIGURE_UNITS.NECK`. Where the
   * shoulders, the chest or the waist are: `FIGURE_AT.body`; as a function it also learns where the clothes are.
   */
  onBody?: React.ReactNode | ((at: BodyAt) => React.ReactNode);
  /** `false` hides the ears: someone whose hair (worn with `onHead`) covers them. */
  ears?: boolean;
  /**
   * `true`: it doesn't breathe or shift its weight while it stands, so it stays exactly in its pose from frame to
   * frame, for a statue, a waxwork or a mannequin. Pair it with `blink={false}`; a pose, a walk or `talk` still
   * move it as they say.
   */
  still?: boolean;
  /**
   * Called every frame, before it is drawn, with where each palm and the head are in the world (metres)
   * and how they are turned (a hand's fingers along its -y, its palm facing -z): to tie a rope to a hand
   * (`Rope`) or keep something with it.
   */
  onHands?: (at: FigureHands) => void;
};

/** A place and a turn in the world. */
export type Placed = { position: THREE.Vector3; quaternion: THREE.Quaternion };
/** Where a figure's palms and head are this frame. */
export type FigureHands = { L: Placed; R: Placed; head: Placed };
const DOWN_Y = new THREE.Vector3(0, -1, 0);

const NECK_GEO = weldNormals(new THREE.CylinderGeometry(1, 1.08, 1, 40, 1, true));

/** The kit's character, in three dimensions. */
export const Figure: React.FC<FigureProps> = ({
  design = {},
  name,
  position = [0, 0, 0],
  path,
  runFrom = 2.6,
  turn,
  face: faceProp,
  pose = "stand",
  expression = "neutral",
  talk = false,
  blink: blinkOn = true,
  gaze = [0, 0],
  tilt = 0,
  seed = 1,
  scale = 1,
  hold,
  seat = 0.45,
  seatAt,
  neck = 60,
  walk,
  mouth = true,
  shape,
  onHead,
  onBody,
  ears: showEars = true,
  onHands,
  still = false,
}) => {
  const { frame: worldFrame, sun } = useWorld();
  // Drawn at the world's frame, noted in a check at the composition's: the two differ inside a <Sequence>.
  const { frame, at: compFrame } = useFigureFrames(worldFrame);
  const { fps } = useVideoConfig();
  const root = React.useRef<THREE.Group>(null);
  useFrame(() => {
    SUN.value.set(sun[0], sun[1], sun[2]);
    // The figure carries its own ink: the world's ink pass would draw a second outline a little off it.
    root.current?.traverse((o) => o.layers.set(NO_INK));
  }, -9);
  // Where the palms and the head are, for `onHands`: markers drawn with them, read once placed.
  const marks = React.useRef<(THREE.Object3D | null)[]>([null, null, null]);
  useFrame(() => {
    if (!onHands || marks.current.some((m) => !m)) return;
    const at = marks.current.map((m) => {
      m!.updateWorldMatrix(true, false);
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      m!.matrixWorld.decompose(position, quaternion, new THREE.Vector3());
      return { position, quaternion };
    });
    onHands({ L: at[0], R: at[1], head: at[2] });
  }, -6);
  // For the framing check: where the head, the hands and the feet are in the picture, every frame.
  const body = React.useRef<THREE.Group>(null);
  const noted = React.useRef<{ head: THREE.Vector3[]; palms: THREE.Vector3[]; neck: THREE.Vector3; legs: [number, number]; sit: number } | null>(null);
  useFrame(({ camera }) => {
    const n = noted.current;
    if (compFrame === null || !n || !body.current || !root.current) return;
    body.current.updateWorldMatrix(true, false);
    const m = body.current.matrixWorld;
    const world = (v: THREE.Vector3) => v.clone().applyMatrix4(m);
    const head = n.head.map(world);
    const middle = head.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(head.length);
    const foot = new THREE.Vector3().setFromMatrixPosition(root.current.matrixWorld);
    const facing = new THREE.Vector3(0, 0, 1).transformDirection(root.current.matrixWorld).setY(0).normalize();
    const toCamera = camera.position.clone().sub(foot).setY(0).normalize();
    const turn = (Math.atan2(facing.x * toCamera.z - facing.z * toCamera.x, facing.dot(toCamera)) * 180) / Math.PI;
    noteFigure({
      at: compFrame,
      frame: worldFrame,
      name,
      id: noteId(design, seed),
      camera,
      head,
      // A palm and the point a hand's width beside it, across the body.
      hands: n.palms.map((p) => ({ at: world(p), side: world(p.clone().add(new THREE.Vector3(40, 0, 0))), fromNeck: [p.x - n.neck.x, n.neck.y - p.y] as const })),
      foot,
      distance: camera.position.distanceTo(middle),
      legs: n.legs,
      sit: n.sit,
      turn,
    });
  });

  const s = { ...DEFAULT_DESIGN, ...design } as Look;
  const fullHeight = (s.height ?? 1.7) * scale;
  const unit = fullHeight / 900;

  const basePose = resolvePoseAt(pose, frame);
  const sit = clamp(basePose.sit ?? 0);
  const walked = walk
    ? walkAt(walk, frame, unit)
    : path && path.length > 0 && sit < (seatAt ? 0.02 : 0.5)
      ? pathWalkAt(path, frame, fps, unit, runFrom)
      : null;
  // On its way down onto a seat (or up from it) the hips move along the path without steps.
  const going = walked && sit < (seatAt ? 0.02 : 0.5) ? walked : null;
  // The hips turn with the stride and the chest answers against them; the head stays level as it goes.
  const phase = going?.phase ?? 0;
  const pelvisYaw = going && going.on > 0.01 ? going.on * 4.5 * Math.sin(phase * Math.PI * 2) : 0;
  const chestYaw = -pelvisYaw * 0.55;

  const posed = going && going.on > 0
    ? mixPose(basePose, walkPose(going.phase, walk?.energy ?? (going as { energy?: number }).energy ?? 1), going.on)
    : basePose;
  let p = still ? posed : breathe(posed, frame, seed);

  // Speech and facial expression.
  const baseFace = resolveFaceAt(expression, frame);
  const blinkVal = blinkOn ? blinkAt(frame, seed) : 1;
  const talkVal =
    typeof talk === "function"
      ? clamp(talk(frame))
      : typeof talk === "number"
        ? clamp(talk)
        : talk
          ? babbleAt(frame, seed)
          : 0;
  const face = useMemo<Face>(() => {
    const f: Face = { ...baseFace, eyeOpen: baseFace.eyeOpen * blinkVal };
    if (talkVal > 0.01) {
      f.mouthOpen = clamp(Math.max(f.mouthOpen * 0.35, talkVal * 0.92), 0, 1);
      f.mouthWidth = lerp(f.mouthWidth, 0.36 + 0.24 * Math.sin(frame * 0.42 + seed), 0.65);
    }
    return f;
  }, [baseFace, blinkVal, talkVal, frame, seed]);

  if (talkVal > 0.02) {
    p = {
      ...p,
      headTilt: p.headTilt + Math.sin(frame * 0.27 + seed * 3) * 2.4 * talkVal,
      squash: p.squash + (talkVal - 0.35) * 0.015,
    };
  }

  // World position & sitting height.
  const rawPos: Vec3 = going
    ? going.pos
    : seatAt && sit > 0.01
      ? (() => {
          // Sitting down from in front of the seat, the hips go back onto it along the path; then it stays there.
          const on = path && path.length > 0 ? pathAt(path, frame) : seatAt;
          return [on[0], Math.max(0, (seatAt[1] > 0 ? seatAt[1] : seat) - unit * FIGURE_SEAT) * sit, on[2]] as Vec3;
        })()
      : path && path.length > 0
        ? pathAt(path, frame)
        : [position[0], position[1] + Math.max(0, seat - unit * FIGURE_SEAT) * sit, position[2]];

  const angle = (() => {
    if (turn !== undefined) return typeof turn === "function" ? turn(frame) : turn;
    if (going && going.on > 0.05) return going.heading;
    if (typeof faceProp === "number") return (faceProp * 180) / Math.PI;
    if (faceProp === "back") return 180;
    if (going) return going.heading;
    return 0;
  })();

  const skirt = s.outfit === "dress" || s.outfit === "robe";
  const sleeve = s.outfit === "overalls" ? s.accent : s.top;
  const trouser = skirt ? shade(s.skin, -0.06) : s.outfit === "overalls" ? s.top : s.bottom;
  const limbW = Math.sqrt(s.wide);
  const tw = TW * s.wide;

  const mats = useMemo(() => ({
    skin: paint(s.skin, { grain: 0.09 }), ear: paint(shade(s.skin, -0.04), { grain: 0.09 }), earIn: paint(shade(s.skin, -0.2), { grain: 0.09 }),
    nose: paint(s.noseColor ?? shade(s.skin, -0.14), { grain: 0.09 }),
    sleeve: paint(sleeve, { grain: 0.12 }), cuff: paint(s.outfit === "suit" || s.outfit === "uniform" ? "#fff6e4" : shade(sleeve, -0.24), { grain: 0.12 }), trouser: paint(trouser, { grain: 0.12 }),
    boot: paint(s.boots, { shine: 0.06, gloss: 28, grain: 0.1 }), sole: paint(shade(s.boots, -0.45), { grain: 0.1 }), welt: paint(shade(s.boots, 0.24), { grain: 0.1 }), soleLight: paint("#f2ece2", { grain: 0.1 }), lace: paint("#f7f2ea", { grain: 0.1 }), accentShoe: paint(s.accent, { grain: 0.1 }),
    hair: paint(s.hairColor, { grain: 0.1 }), hairCut: paint(s.hairColor, { grain: 0.1, cut: true }),
    hairBack: (() => { const m = paint(shade(s.hairColor, -0.18), { grain: 0.1 }); m.side = THREE.DoubleSide; return m; })(),
    hat: paint(s.hatColor, { grain: 0.14 }), hatCut: paint(s.hatColor, { grain: 0.14, cut: true }),
    band: paint(shade(s.hatColor, -0.2), { grain: 0.14 }),
    bandCut: paint(s.hat === "straw" ? s.accent : shade(s.hatColor, s.hat === "helmet" ? -0.3 : -0.2), { grain: 0.14, cut: true }),
    dark: paint(shade(s.hatColor, -0.4), { grain: 0.12 }), accent: paint(s.accent, { grain: 0.12 }),
    white: paint(s.hat === "beanie" ? shade(s.hatColor, 0.4) : "#fff6e4", { grain: 0.13 }), whiteCut: paint("#fff6e4", { grain: 0.13, cut: true }),
    frames: paint("#2a1a2c", { shine: 0.25, gloss: 60, grain: 0.05 }),
    shirt: paint("#fff6e4", { grain: 0.1 }),
    lapel: paint(shade(s.top, 0.16), { grain: 0.12 }),
    beard: paint(s.hairColor, { grain: 0.11, cut: true, cutEdge: 0.35 }),
    inkEdge: new THREE.MeshBasicMaterial({ color: INK }),
  }), [s.skin, s.noseColor, sleeve, trouser, s.boots, s.hairColor, s.hatColor, s.hat, s.accent, s.top]);  const moustache = useMemo(() => (s.beard === "moustache" || s.beard === "full" ? solid(pathShapes(flipPath(moustachePath(), 1, -1)), 12, 5) : null), [s.beard]);

  // Head: plain skin, with the face as a decal over it. Reuse one canvas and redraw when expression/mouth changes.
  const skull = useMemo(() => builtOnce("figure skull", () => skullGeometry()), []);
  const decal = useMemo(() => faceDecal(), []);
  // The face is drawn again, and sent to the card whole, at every blink and mouth move. In the editor a head is a
  // few hundred pixels at most: 1024 sends a quarter (2048 cost 16 MB, three times a second, in agloe).
  const { isRendering } = useRemotionEnvironment();
  const faceSize = isRendering ? 2048 : 1024;
  const faceCanvas = useMemo(() => {
    const el = document.createElement("canvas");
    el.width = faceSize;
    el.height = faceSize;
    const t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return { el, t, size: faceSize };
  }, [faceSize]);
  useEffect(() => () => faceCanvas.t.dispose(), [faceCanvas]);
  const faceKey = `${s.hairColor}|${s.hair}|${s.headSize}|${s.skin}|${s.beard}|${face.eye.toFixed(3)}|${face.eyeOpen.toFixed(3)}|${face.pupil.toFixed(3)}|${face.brow.toFixed(3)}|${face.browTilt.toFixed(3)}|${face.mouth.toFixed(3)}|${face.mouthOpen.toFixed(3)}|${face.mouthWidth.toFixed(3)}|${face.teeth.toFixed(2)}|${face.blush.toFixed(2)}|${face.arcs.toFixed(2)}|${face.out.toFixed(2)}|${gaze[0].toFixed(3)}|${gaze[1].toFixed(3)}|${mouth}`;
  useMemo(() => {
    const c = faceCanvas.el.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, faceCanvas.size, faceCanvas.size);
    onFace(c, faceCanvas.size);
    drawFace(c, s, face, gaze, mouth);
    faceCanvas.t.needsUpdate = true;
  }, [faceCanvas, faceKey]);
  const faceMat = useMemo(() => paint("#ffffff", { map: faceCanvas.t, sticker: true, grain: 0.09 }), [faceCanvas.t]);
  useEffect(() => () => faceMat.dispose(), [faceMat]);

  const capped = s.hair === "short" || s.hair === "bun" || s.hair === "curly" || s.hair === "spiky" || s.hair === "long" || s.hair === "bob";
  const hair = useMemo(() => (capped ? hairGeometry(s) : null), [capped, s.hair]);
  useEffect(() => () => hair?.dispose(), [hair]);
  const beard = useMemo(() => (s.beard === "full" ? beardGeometry() : null), [s.beard]);
  useEffect(() => () => beard?.dispose(), [beard]);

  // The right ear, and the left one drawn mirrored (the card scales it by -1 across): same height.
  const ears = useMemo(() => ({
    R: [solid(pathShapes(flipPath(EAR, 1, -1)), 16, 7), solid(pathShapes(flipPath(EAR_IN, 1, -1)), 2, 1.5)],
    L: [solid(pathShapes(flipPath(EAR, -1, -1)), 16, 7), solid(pathShapes(flipPath(EAR_IN, -1, -1)), 2, 1.5)],
  }), []);
  const tuft = useMemo(() => (s.hair === "tuft" ? solid(pathShapes(flipPath(tuftPath(), 1, -1)), 34, 16) : null), [s.hair]);

  const long = skirt || s.outfit === "coat" || s.outfit === "robe";
  const flare = shape?.flare ?? (skirt ? 1.42 : s.outfit === "coat" ? 1.16 : 1.02);
  const shoulders = shape?.shoulders ?? (s.outfit === "dress" ? 0.7 : 0.86);
  const torso = useMemo(() => torsoGeometry(tw, flare, shoulders, long), [tw, flare, shoulders, long]);
  const torsoRest = useMemo(() => Float32Array.from(torso.attributes.position.array as Float32Array), [torso]);
  const torsoMap = useMemo(() => canvasTexture(2048, 1024, (c) => drawOutfit(c, s, tw, long)), [s.outfit, s.top, s.accent, s.bottom, s.skin, tw, long]);
  useEffect(() => () => torsoMap.dispose(), [torsoMap]);
  const torsoMat = useMemo(() => paint("#ffffff", { map: torsoMap, shine: 0.06 }), [torsoMap]);

  const headPos = new THREE.Vector3(0, NECK + neck - p.headDrop * H, 0);
  // Subtle head yaw and pitch accompanying gaze so looking at someone turns the head naturally.
  const headYaw = clamp(gaze[0], -1, 1) * 14;
  const headPitch = clamp(gaze[1], -1, 1) * 8;
  const shirtCuff = s.outfit === "suit" || s.outfit === "uniform";
  const palmDist = shirtCuff ? 36 : 32;
  const forearmLen = BONE + PALM * 0.2;

  // Limbs: from a round shoulder and hip, bent at the elbow and knee.
  const shoulderX = Math.min(tw * 0.42, tw * 0.43 - 5);
  const arm = (k: number, l: Limb, inward: number, extra = 0) => {
    const out = l.out * (1 - inward) - inward * 22 + extra;
    // An arm that goes up (`up`) rises on its own side, as the card's cheer and wave: its swing is for a lowered arm.
    const up = clamp(l.up ?? 0);
    const sw = (l.swing + inward * 20) * (1 - up);
    const a = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
    // The chest answers the hips: the shoulder on the forward-leg side goes back instead of turning with them.
    a.z += k * chestYaw * 1.4;
    const e = a.clone().addScaledVector(along(k, out, sw), BONE);
    const fore = along(k, lerp(out * 0.7, out + 10, up) - inward * 40, sw + Math.abs(l.bend) * (1 - up) + inward * 40);
    // The upper arm rolls, so the elbow points forwards, backwards or out, not only in one plane.
    const twist = rad(l.twist ?? 0);
    if (twist) fore.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(e.clone().sub(a).normalize(), twist));
    const w = e.clone().addScaledVector(fore.normalize(), forearmLen);
    return { a, e, w, dir: w.clone().sub(e).normalize() };
  };
  const leg = (k: number, l: Limb, lift: number) => {
    const h = new THREE.Vector3(k * tw * 0.27, HIP_Y + 30 + lift, 0);
    // When sitting (`sit > 0`), thighs reach forward (+z) and knees bend straight down (-y) without ground-clamping the foot.
    const thighDir = sit > 0.01
      ? along(k, l.out * 0.35, l.swing).lerp(new THREE.Vector3(k * 0.08, -0.12, 0.98).normalize(), sit).normalize()
      : along(k, l.out * 0.6, l.swing);
    const shinDir = sit > 0.01
      ? along(k, l.out * 0.2, l.swing + l.bend).lerp(new THREE.Vector3(k * 0.04, -0.98, 0.12).normalize(), sit).normalize()
      : along(k, l.out * 0.3, l.swing + l.bend);
    const kn = new THREE.Vector3(k * tw * 0.27, HIP_Y, 0).addScaledVector(thighDir, LEG);
    const f = kn.clone().addScaledVector(shinDir, LEG);
    if (sit < 0.5) f.y = Math.max(FOOT_Y + 30, f.y);
    kn.y += lift;
    f.y += lift;
    return { h, kn, f, tilt: sit > 0.5 ? 0 : 0 };
  };
  // An arm hanging by the body is opened just enough that its hand and forearm stay out of the clothes (a wide
  // dress swallowed them). Arms brought in front or raised are left as their pose says.
  const clearArm = (k: number, l: Limb, inward: number) => {
    let g = arm(k, l, inward);
    if (inward > 0.3 || (l.up ?? 0) > 0.3) return g;
    const touches = (a: ReturnType<typeof arm>) =>
      intoTorso(torso, a.w.clone().addScaledVector(a.dir, 34), 30) || intoTorso(torso, a.w, 24) || intoTorso(torso, a.e.clone().lerp(a.w, 0.5), 24);
    for (let extra = 2; extra <= 60 && touches(g); extra += 2) g = arm(k, l, inward, extra);
    return g;
  };
  const arms = [clearArm(-1, p.armL, p.inL), clearArm(1, p.armR, p.inR)];
  const handPoses: [HandPose, HandPose] = [handOf(p.armL), handOf(p.armR)];
  const restTurns: [number, number] = [
    (1 - clamp(p.armL.up ?? 0)) * (1 - clamp(p.inL * 2)),
    (1 - clamp(p.armR.up ?? 0)) * (1 - clamp(p.inR * 2)),
  ];
  const palmRotOffsets: [THREE.Euler | null, THREE.Euler | null] = [null, null];
  const palmNormals: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];
  /** Hands that hold a 3D object: their turn and fingers come from the grip, not from the forearm. */
  const heldGrips: [{ turn: THREE.Quaternion; dir: THREE.Vector3; grip: HandGrip } | null, { turn: THREE.Quaternion; dir: THREE.Vector3; grip: HandGrip } | null] = [null, null];

  // Face-relative 3D landmarks in torso space (mouth, eyes, chest).
  const headFrontZ = (W / 2) * DEPTH;
  const toHeadWorld = (hx: number, hy: number, hz: number) => {
    const v = new THREE.Vector3(hx, hy, hz);
    v.applyEuler(new THREE.Euler(rad(headPitch), rad(headYaw), rad(-p.headTilt), "YXZ"));
    return v.add(headPos);
  };
  const mouth3D = toHeadWorld(0, H * 0.14, headFrontZ + 30);
  const eye3D = (k: number) => toHeadWorld(k * W * 0.2, H * 0.47, headFrontZ + 28);
  const chest3D = new THREE.Vector3(0, SHOULDER_Y - BONE * 0.72, 108);

  // 1) Hands-to-face poses (`think`, `facepalm`, `hide`) via `reachL` and `reachR`.
  const applyFaceReach = (idx: 0 | 1, reach?: Reach) => {
    if (!reach || reach.on <= 0.01) return;
    const k = idx === 0 ? -1 : 1;
    const w = clamp(reach.on);
    const up = clamp(reach.up);
    const near = reach.near ?? 0;
    // Target point on the front of the face: `up = 0` at chin, `up = 1` at eyes/forehead.
    // 0 is the chin, 1 the forehead: a thinking hand belongs below the mouth, not over the nose.
    const faceY = lerp(-H * 0.34, H * 0.46, up);
    const faceX = k * Math.max(20, reach.out);
    // Clear the 3D nose sphere around `up ~ 0.3..0.85` when the hand is near the middle of the face.
    const noseClear = (1 - clamp(Math.abs(up - 0.5) / 0.45)) * (1 - clamp((Math.abs(faceX) - 18) / 36)) * 28;
    const faceZ = headFrontZ + (near > 0.5 ? 36 : 30) + noseClear;
    const palmTarget = toHeadWorld(faceX, faceY, faceZ);
    // Finger tips / upper palm touch the face; place the wrist below the palm target so the fingers reach up onto the face.
    const desiredDir = new THREE.Vector3(k * -0.22, 0.92, 0.25).normalize();
    const wristTarget = palmTarget.clone().addScaledVector(desiredDir, -palmDist);
    const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
    // The elbow goes out and down for the chin; out and up for the forehead.
    const pole = new THREE.Vector3(k * (shoulderX + 70), SHOULDER_Y - lerp(110, 45, up), lerp(85, 20, up));
    const solved = solveArmIK(shoulder, wristTarget, BONE, forearmLen, pole);
    arms[idx] = {
      a: arms[idx].a.clone().lerp(solved.a, w),
      e: arms[idx].e.clone().lerp(solved.e, w),
      w: arms[idx].w.clone().lerp(solved.w, w),
      dir: arms[idx].dir.clone().lerp(solved.dir, w).normalize(),
    };
    // Gently curl the fingers so they contour to the cheek/forehead/chin instead of sticking out flat.
    const curHand = handPoses[idx];
    if (curHand.index < 0.3 && curHand.curl < 0.35) {
      handPoses[idx] = mixHand(curHand, { curl: 0.58, spread: 0.2, index: 0 }, w);
    }
    restTurns[idx] *= 1 - w;
    // Orient the palm towards the face (-z) so the inner palm covers the face/chin cleanly.
    palmRotOffsets[idx] = new THREE.Euler(0.18 * w, Math.PI * w, 0);
  };
  applyFaceReach(0, p.reachL);
  applyFaceReach(1, p.reachR);

  // 2) Held objects (`hold`): single-hand props (`heldDrink`, tools, cards), two-hand sheets (`heldSheet`), and big two-hand props.
  // Each HeldPiece is positioned in torso space right at the palm grip point (upright in world Y, not rotated by the forearm's quaternion),
  // while the palm and curled fingers embrace its measured grip edge from behind/side and wrap over the front.
  type RenderedHeld = {
    item: Held;
    at: HeldAt;
    worldAt: THREE.Vector3;
    rotZ?: number;
    rotY?: number;
    rotX?: number;
  };
  const renderedHelds: RenderedHeld[] = [];

  if (hold && hold.length > 0) {
    const placesOf = (k: 1 | -1) => ({
      eye: { x: k * W * 0.2, y: -(headPos.y + H * 0.47) },
      mouth: { x: 0, y: -(headPos.y + H * 0.14) },
      chest: { x: 0, y: -(SHOULDER_Y - BONE * 0.65) },
      head: { x: 0, y: -headPos.y },
      side: (angle >= 0 ? 1 : -1) as 1 | -1,
      turn: rad(angle),
    });

    // Detect paired sheet items (`heldSheet` emits 2 items on L and R with `grip: "edge"`, where one draws using `other`).
    const isTwoHandSheet =
      hold.length === 2 &&
      ((hold[0].hand === "L" && hold[1].hand === "R") || (hold[0].hand === "R" && hold[1].hand === "L")) &&
      hold[0].grip === "edge" &&
      hold[1].grip === "edge";

    if (isTwoHandSheet) {
      const leftItem = hold.find((h) => h.hand === "L")!;
      const rightItem = hold.find((h) => h.hand === "R")!;
      const pL = typeof leftItem.to === "function" ? leftItem.to(placesOf(-1)) : { x: -75, y: -(SHOULDER_Y - BONE * 0.62) };
      const pR = typeof rightItem.to === "function" ? rightItem.to(placesOf(1)) : { x: 75, y: -(SHOULDER_Y - BONE * 0.62) };
      const halfW = clamp(Math.abs(pR.x - pL.x) * 0.5, 48, 125);
      const sheetY = clamp((-pL.y + -pR.y) * 0.5, HIP_Y + 40, SHOULDER_Y + 20);
      const sheetZ = 132;

      ([-1, 1] as const).forEach((k) => {
        const idx: 0 | 1 = k < 0 ? 0 : 1;
        const item = k < 0 ? leftItem : rightItem;
        const w = clamp(item.reach ?? 1);
        const palmTarget = new THREE.Vector3(k * halfW, sheetY, sheetZ - 10);
        const desiredDir = new THREE.Vector3(k * 0.25, 0.65, 0.7).normalize();
        const wristTarget = palmTarget.clone().addScaledVector(desiredDir, -palmDist);
        const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
        const pole = new THREE.Vector3(k * (shoulderX + 75), SHOULDER_Y - 105, 65);
        const solved = solveArmIK(shoulder, wristTarget, BONE, forearmLen, pole);
        arms[idx] = {
          a: arms[idx].a.clone().lerp(solved.a, w),
          e: arms[idx].e.clone().lerp(solved.e, w),
          w: arms[idx].w.clone().lerp(solved.w, w),
          dir: arms[idx].dir.clone().lerp(solved.dir, w).normalize(),
        };
        const edgeHand: HandPose = { curl: 0.98, spread: 0.08, index: 0 };
        handPoses[idx] = mixHand(handPoses[idx], edgeHand, Math.max(0.88, w));
        restTurns[idx] = 0;
        // Both palms face the back of the sheet, so the fingers come round its side edges and the thumbs rest on the front.
        palmNormals[idx] = new THREE.Vector3(0, 0, 1);
        palmRotOffsets[idx] = null;
      });

      const leftPalm = arms[0].w.clone().addScaledVector(arms[0].dir, palmDist);
      const rightPalm = arms[1].w.clone().addScaledVector(arms[1].dir, palmDist);
      const otherFromR: P = { x: leftPalm.x - rightPalm.x, y: -(leftPalm.y - rightPalm.y) };
      const atR: HeldAt = {
        other: otherFromR,
        frame,
        side: 1,
        turn: 0,
        k: 1,
        angle: Math.atan2(arms[1].dir.x, -arms[1].dir.y),
      };
      // `rightItem.draw` in `heldSheet` translates by `(other.x / 2, other.y / 2)` from the right hand's origin.
      renderedHelds.push({
        item: rightItem,
        at: atR,
        worldAt: rightPalm.clone().add(new THREE.Vector3(0, 0, 15)),
        rotX: -0.06,
      });
    } else {
      for (const h of hold) {
        const idx: 0 | 1 = h.hand === "L" ? 0 : 1;
        const k: 1 | -1 = idx === 0 ? -1 : 1;
        const reachAmt = clamp(h.reach ?? (h.to ? 1 : 0));
        const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
        const myPalm0 = arms[idx].w.clone().addScaledVector(arms[idx].dir, palmDist);
        const otherPalm0 = arms[otherIdx].w.clone().addScaledVector(arms[otherIdx].dir, palmDist);
        const baseAt: HeldAt = {
          other: { x: otherPalm0.x - myPalm0.x, y: -(otherPalm0.y - myPalm0.y) },
          frame,
          side: 1,
          turn: 0,
          k,
          angle: Math.atan2(arms[idx].dir.x, -arms[idx].dir.y),
        };

        // A 3D object taken with both hands: put where it goes once, then each hand from its own grab
        // surface and each arm to its wrist. It is the whole of what the hands hold.
        const own = h.object;
        // An object of one's own, as the kit's ones are: its model lit in any world, told the world's down.
        const ownModel = (turn: THREE.Quaternion) =>
          own ? <Lit>{typeof own.model === "function" ? own.model({ down: new THREE.Vector3(0, -1, 0).applyQuaternion(turn.clone().invert()), frame }) : own.model}</Lit> : null;
        const two = h.shape === "newspaper" || h.shape === "box" ? BOTH[h.shape] : own?.both ? { grasp: own.both, model: null, carry: own.carry === "read" ? "read" : "carry" } : null;
        if (two) {
          const reading = two.carry === "read";
          const bob = going ? going.on * 3 * Math.sin(going.phase * Math.PI * 4) : 0;
          const turnO = reading
            ? new THREE.Quaternion()
                .setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.3)
                .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI))
            : new THREE.Quaternion();
          const objAt = reading ? new THREE.Vector3(0, SHOULDER_Y - 45, 178) : new THREE.Vector3(0, HIP_Y + 125 + bob, 150);
          const placed = new THREE.Matrix4().compose(objAt, turnO, new THREE.Vector3(1, 1, 1));
          ([0, 1] as const).forEach((side) => {
            const kk = side === 0 ? -1 : 1;
            const grip = gripOn(two.grasp[side === 0 ? "L" : "R"], kk);
            const handAt = new THREE.Vector3();
            const handTurn = new THREE.Quaternion();
            placed.clone().multiply(grip.hand).decompose(handAt, handTurn, new THREE.Vector3());
            const fingerDir = new THREE.Vector3().setFromMatrixColumn(grip.hand, 1).multiplyScalar(-1).applyQuaternion(turnO).normalize();
            const shoulder = new THREE.Vector3(kk * shoulderX, SHOULDER_Y, 0);
            const pole = shoulder.clone().add(new THREE.Vector3(kk * 60, -100, reading ? -10 : -40));
            arms[side] = solveArmIK(shoulder, handAt.clone().addScaledVector(fingerDir, -palmDist), BONE, forearmLen, pole);
            restTurns[side] = 0;
            palmNormals[side] = null;
            palmRotOffsets[side] = null;
            heldGrips[side] = {
              turn: handTurn,
              dir: fingerDir,
              grip: { fingers: grip.fingers, thumb: grip.thumb, object: grip.object, model: side === 0 ? (own ? ownModel(turnO) : two.model) : null },
            };
          });
          break;
        }

        const single = (h.shape ? PROPS[h.shape as keyof typeof PROPS] : own?.grasp ? { grasp: own.grasp, graspL: own.graspL, model: null, carry: own.carry ?? "front", aim: own.aim, lip: null } : null) as CarryEntry | null;
        // In the fist where the pose puts the hand: the arm stays as the pose has it, the palm turned in.
        if (single && single.carry === "fist") {
          const grip = gripOn(k < 0 && single.graspL ? single.graspL : single.grasp, k);
          const dir = arms[idx].dir.clone().normalize();
          const ey = dir.clone().negate();
          const ez = new THREE.Vector3(k, 0, 0).addScaledVector(ey, -ey.x * k).normalize();
          const handTurn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(ey, ez), ey, ez));
          const objTurn = handTurn.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(grip.object));
          restTurns[idx] = 0;
          palmNormals[idx] = null;
          palmRotOffsets[idx] = null;
          heldGrips[idx] = { turn: handTurn, dir, grip: { fingers: grip.fingers, thumb: grip.thumb, object: grip.object, model: own ? ownModel(objTurn) : single.model } };
          continue;
        }

        // Held its own way: up over the head, aimed ahead, or pulled behind on its wheels.
        if (single && CARRIED_OWN_WAY.has(single.carry)) {
          const prop = single as unknown as OwnWay;
          const grip = gripOn(k < 0 && prop.graspL ? prop.graspL : prop.grasp, k);
          const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
          const placed = placeCarried(prop, k, { shoulderX, going, reach: BONE + forearmLen, palmDist });
          const handWorld = new THREE.Matrix4().compose(placed.at, placed.turn, new THREE.Vector3(1, 1, 1)).multiply(grip.hand);
          const handAt = new THREE.Vector3();
          const handTurn = new THREE.Quaternion();
          handWorld.decompose(handAt, handTurn, new THREE.Vector3());
          const fingerDir = new THREE.Vector3().setFromMatrixColumn(grip.hand, 1).multiplyScalar(-1).applyQuaternion(placed.turn).normalize();
          arms[idx] = solveArmIK(shoulder, handAt.clone().addScaledVector(fingerDir, -palmDist), BONE, forearmLen, shoulder.clone().add(placed.pole));
          restTurns[idx] = 0;
          palmNormals[idx] = null;
          palmRotOffsets[idx] = null;
          // The wheels roll as far as the figure goes.
          const model = h.shape === "suitcase" ? <Lit><RealSuitcase spin={(going?.distance ?? 0) / (SUITCASE.wheelR * unit)} /></Lit> : own ? ownModel(placed.turn) : prop.model;
          heldGrips[idx] = { turn: handTurn, dir: fingerDir, grip: { fingers: grip.fingers, thumb: grip.thumb, object: grip.object, model } };
          continue;
        }

        // A 3D object: it is put where it goes first (a cup stays upright), the hand comes from its grip
        // (`grasp.ts`) and the arm only reaches that wrist.
        if (single) {
          const prop = single;
          const grip = gripOn(prop.grasp, k);
          const sip = prop.lip && h.to ? smoother(reachAmt) : 0;
          const handInObj = new THREE.Vector3().setFromMatrixPosition(grip.hand);
          const fingersInObj = new THREE.Vector3().setFromMatrixColumn(grip.hand, 1).multiplyScalar(-1);
          const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
          // The object's own turn. A drink stays upright, turned round for the left hand, its fingers forward and a
          // little in, more across when drinking with its rim tipped to the lips. A case hangs along the leg and
          // swings a little behind the step. A phone or a book turns its front to the eyes, tipped back.
          const swingCase = prop.carry === "hang" && going ? going.on * 0.12 * Math.sin(going.phase * Math.PI * 2 - 1.1) : 0;
          const turnO =
            prop.carry === "read"
              ? new THREE.Quaternion()
                  .setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.65)
                  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI + k * 0.25))
              : new THREE.Quaternion()
                  .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -(prop.lip?.tilt ?? 0) * sip + swingCase)
                  .multiply(
                    new THREE.Quaternion().setFromAxisAngle(
                      new THREE.Vector3(0, 1, 0),
                      (k > 0 ? 0 : Math.PI) - (prop.lip ? k * lerp(0.35, 0.95, sip) : 0),
                    ),
                  );
          const fingerDir = fingersInObj.clone().applyQuaternion(turnO).normalize();
          let objAt: THREE.Vector3;
          if (prop.carry === "read") {
            // Before the chest, a little to its own side, where the eyes look down on it.
            objAt = new THREE.Vector3(k * 24, SHOULDER_Y - 22, 155);
          } else {
            // Carrying a drink: the elbow by the waist, the forearm forward. A case: the arm hangs with its weight.
            const restWrist =
              prop.carry === "front"
                ? new THREE.Vector3(k * (shoulderX + 2), SHOULDER_Y - 100, 100)
                : shoulder.clone().add(new THREE.Vector3(k * 24, -(BONE + forearmLen) * 0.97, 8));
            objAt = restWrist.clone().addScaledVector(fingerDir, palmDist).sub(handInObj.clone().applyQuaternion(turnO));
          }
          if (sip > 0 && prop.lip) {
            // Drinking: the side of the opening nearest the face touches the lips.
            const toFace = new THREE.Vector3(0, 0, -1).applyQuaternion(turnO.clone().invert());
            toFace.y = 0;
            const rim = toFace.normalize().multiplyScalar(prop.lip.out).setY(prop.lip.top);
            objAt = objAt.lerp(mouth3D.clone().add(new THREE.Vector3(0, -4, 4)).sub(rim.applyQuaternion(turnO)), sip);
          }
          const handWorld = new THREE.Matrix4().compose(objAt, turnO, new THREE.Vector3(1, 1, 1)).multiply(grip.hand);
          const handAt = new THREE.Vector3();
          const handTurn = new THREE.Quaternion();
          handWorld.decompose(handAt, handTurn, new THREE.Vector3());
          const wristAt = handAt.clone().addScaledVector(fingerDir, -palmDist);
          // The elbow hangs down and a little back, and goes out as a cup comes up.
          const pole = shoulder.clone().add(
            prop.carry === "hang"
              ? new THREE.Vector3(k * 20, -60, -90)
              : prop.carry === "read"
                ? new THREE.Vector3(k * 55, -100, -10)
                : new THREE.Vector3(k * lerp(25, 70, sip), -100, lerp(-30, 10, sip)),
          );
          arms[idx] = solveArmIK(shoulder, wristAt, BONE, forearmLen, pole);
          restTurns[idx] = 0;
          palmNormals[idx] = null;
          palmRotOffsets[idx] = null;
          heldGrips[idx] = {
            turn: handTurn,
            dir: fingerDir,
            grip: { fingers: grip.fingers, thumb: grip.thumb, object: grip.object, model: own ? ownModel(turnO) : prop.model },
          };
          continue;
        }

        // Measure the item's 2D silhouette first so we know its natural edge and span.
        const measured = measureHeld(h, baseAt);
        const g = measured.grip && !("left" in measured.grip) ? measured.grip : null;
        const gripKind = h.grip ?? "wrap";
        const intoAngle = g ? g.into : h.into ?? (k > 0 ? Math.PI : 0);
        // A handle below (a briefcase) is taken from the side of the body.
        const below = Math.sin(intoAngle) < -0.4;
        // The object's body lies this way from the grip: the palm faces it and the fingers close round it.
        // A handle is taken with the palm towards the body, the fingers closing round the bar.
        const gripNormal = gripKind === "edge"
            ? new THREE.Vector3(0, 0, 1)
            : below
              ? new THREE.Vector3(-k, 0, 0.2).normalize()
              : new THREE.Vector3(Math.cos(intoAngle), Math.sin(intoAngle), 0.35).normalize();
        const approach = gripKind === "edge"
            ? new THREE.Vector3(k * 0.22, 0.68, 0.7).normalize()
            : below
              ? new THREE.Vector3(k * 0.04, -0.98, 0.18).normalize()
              : new THREE.Vector3(k * 0.28, 0.58, 0.76).normalize();
        // The elbow stays below and outside a low grip, and comes up and out as the hand rises.
        const poleFor = (raise: number) => new THREE.Vector3(k * (shoulderX + 82), SHOULDER_Y - lerp(105, 55, raise), lerp(-20, 55, raise));

        // Check if it is a two-handed Big prop (`gripOfDrawing` returned `{ left, right, weight }`).
        if (measured.grip && "left" in measured.grip) {
          const big = measured.grip;
          const center3D = new THREE.Vector3(0, SHOULDER_Y - BONE * 0.78, 126);
          if (h.to && reachAmt > 0) {
            const target3D =
              h.to === "mouth"
                ? mouth3D
                : h.to === "eye"
                  ? eye3D(k)
                  : chest3D;
            center3D.lerp(target3D, reachAmt);
          }
          const halfSpan = clamp((big.right - big.left) * 0.5, 45, 135);
          ([-1, 1] as const).forEach((sideK) => {
            const sIdx: 0 | 1 = sideK < 0 ? 0 : 1;
            const palmTarget = center3D.clone().add(new THREE.Vector3(sideK * halfSpan, 0, 0));
            const desiredDir = new THREE.Vector3(sideK * -0.3, 0.7, 0.62).normalize();
            const wristTarget = palmTarget.clone().addScaledVector(desiredDir, -palmDist);
            const shoulder = new THREE.Vector3(sideK * shoulderX, SHOULDER_Y, 0);
            const pole = new THREE.Vector3(sideK * (shoulderX + 75), SHOULDER_Y - 110, 60);
            const solved = solveArmIK(shoulder, wristTarget, BONE, forearmLen, pole);
            arms[sIdx] = solved;
            handPoses[sIdx] = { curl: 0.85, spread: 0.25, index: 0 };
            palmNormals[sIdx] = new THREE.Vector3(-sideK, 0, 0);
            restTurns[sIdx] = 0;
          });
          renderedHelds.push({
            item: h,
            at: baseAt,
            worldAt: center3D.clone().add(new THREE.Vector3(0, 0, 6)),
          });
          continue;
        }

        // Single-hand held item (`heldDrink`, tool, card, briefcase, etc.).
        const limb = idx === 0 ? p.armL : p.armR;
        const isDefaultHanging = Math.abs(limb.swing) < 30 && (limb.up ?? 0) < 0.2 && Math.abs(limb.bend) < 35;
        // A briefcase hangs from a nearly straight arm at the side; a mug is carried at the waist.
        const carryDown = gripKind === "wrap" && below && !h.to;
        if ((isDefaultHanging || carryDown) && reachAmt < 0.99) {
          const carryY = carryDown
            ? SHOULDER_Y - BONE * 1.95
            : sit > 0.3
              ? SHOULDER_Y - BONE * 0.72
              : SHOULDER_Y - BONE * 1.08;
          const carryZ = carryDown ? 30 : sit > 0.3 ? 136 : 104;
          const carryPalm = new THREE.Vector3(k * (shoulderX + (carryDown ? 12 : 58)), carryY, carryZ);
          const carryWrist = carryPalm.clone().addScaledVector(approach, -palmDist);
          const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
          const carryPole = carryDown
            ? new THREE.Vector3(k * (shoulderX + 36), SHOULDER_Y - 90, -20)
            : poleFor(0);
          const carryArm = solveArmIK(shoulder, carryWrist, BONE, forearmLen, carryPole);
          arms[idx] = {
            a: carryArm.a,
            e: arms[idx].e.clone().lerp(carryArm.e, 0.9),
            w: arms[idx].w.clone().lerp(carryArm.w, 0.9),
            dir: arms[idx].dir.clone().lerp(carryArm.dir, 0.9).normalize(),
          };
        }

        // If `to` is specified (`"mouth"`, `"eye"`, `"chest"` or function) and `reach > 0`, guide the palm to that target!
        if (h.to && reachAmt > 0.01) {
          const places = placesOf(k);
          const target3D =
            h.to === "mouth"
              ? mouth3D.clone().add(new THREE.Vector3(k * 28, -22, 34))
              : h.to === "eye"
                ? eye3D(k).clone().add(new THREE.Vector3(k * 22, -10, 32))
                : h.to === "chest"
                  ? chest3D.clone().add(new THREE.Vector3(k * 20, 0, 20))
                  : (() => {
                      const pt = h.to(places);
                      // Keep well in front of the head/face (+z >= headFrontZ + 44) when raised towards the mouth/eyes.
                      const zClear = -pt.y > SHOULDER_Y - 30 ? headFrontZ + 46 : 112;
                      return new THREE.Vector3(pt.x, -pt.y, zClear);
                    })();
          if (h.point) {
            target3D.x -= k * Math.abs(h.point[0]) * 0.45;
            target3D.y += h.point[1] * 0.55;
          }
          const wristTarget = target3D.clone().addScaledVector(approach, -palmDist);
          const shoulder = new THREE.Vector3(k * shoulderX, SHOULDER_Y, 0);
          const solved = solveArmIK(shoulder, wristTarget, BONE, forearmLen, poleFor(reachAmt));
          arms[idx] = {
            a: arms[idx].a.clone().lerp(solved.a, reachAmt),
            e: arms[idx].e.clone().lerp(solved.e, reachAmt),
            w: arms[idx].w.clone().lerp(solved.w, reachAmt),
            dir: arms[idx].dir.clone().lerp(solved.dir, reachAmt).normalize(),
          };
        }

        // Close the fingers round the grip, not on a fixed open hand.
        const closedHand: HandPose = gripKind === "edge"
            ? { curl: 0.98, spread: 0.08, index: 0 }
            : { curl: 0.95, spread: 0.08, index: 0 };
        handPoses[idx] = mixHand(handPoses[idx], closedHand, 0.98);
        restTurns[idx] = 0;
        palmNormals[idx] = gripNormal;
        palmRotOffsets[idx] = null;

        const palmPos = arms[idx].w.clone().addScaledVector(arms[idx].dir, palmDist);
        const edgeDist = g ? g.edge : 0;
        const edgeShiftX = clamp(-Math.cos(intoAngle) * edgeDist * 0.45, -18, 18);
        const edgeShiftY = clamp(Math.sin(intoAngle) * edgeDist * 0.45, -18, 18);
        const finalAt: HeldAt = {
          ...baseAt,
          angle: Math.atan2(arms[idx].dir.x, -arms[idx].dir.y),
        };
        renderedHelds.push({
          item: h,
          at: finalAt,
          worldAt: palmPos.clone().addScaledVector(gripNormal, below ? 2 : 15).add(new THREE.Vector3(below ? 0 : edgeShiftX, below ? 0 : edgeShiftY, 0)),
        });
      }
    }
  }

  // Walking, the feet go where the step puts them and the legs reach them; the hip comes down as far as
  // the legs need, and the body goes over the foot that bears the weight.
  const steps = going && going.on > 0 ? going.feet : null;
  if (compFrame !== null) {
    const hw = W * 0.53;
    noted.current = {
      head: [-1, 1].flatMap((x) => [-16, H].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(headPos.x + x * hw, headPos.y + y, headPos.z + z * hw * DEPTH)))),
      palms: arms.map((g) => g.w.clone().addScaledVector(g.dir, palmDist)),
      neck: new THREE.Vector3(0, NECK, 0),
      // Where each foot is along the stride: it changes only while the feet step.
      legs: steps ? [steps[0].z / 20, steps[1].z / 20] : [0, 0],
      sit,
    };
  }
  const on = going?.on ?? 0;
  // Over the foot that bears the weight, smoothly; standing, a slow shift from one leg to the other.
  let sway = steps ? on * (p.sway || 7 * Math.sin(phase * Math.PI * 2)) : still ? 0 : Math.sin(frame * 0.018 + seed * 2.1) * 2.4;
  // A real gait turns the hips one way and the shoulders the other, rolls the body over the stance foot and
  // keeps the head level; a load on one arm drops that shoulder and leans the body away from it.
  const loadK = hold?.length ? (hold.some((h) => h.hand === "R") ? 1 : -1) : 0;
  const bodyRoll = (steps ? -sway * 0.22 : 0) + loadK * 0.9;
  const sheetPitch = hold && hold.length === 2 ? 6 : 0;
  const ankles = steps?.map((f, i) => new THREE.Vector3((i ? 1 : -1) * tw * 0.27, ANKLE_Y + f.y, f.z));
  const reach = 2 * IK_BONE * 0.985;
  const drop = ankles
    ? Math.min(0, ...ankles.map((a) => a.y + Math.sqrt(Math.max(0, reach * reach - a.z * a.z)) - HIP_Y))
    : 0;
  // Crouching: the hips go down with the feet kept on the floor (only standing still, not walking or seated).
  const squat = !ankles && sit < 0.1 ? clamp(p.squat ?? 0) : 0;
  let lift = steps ? drop : -p.bob * H - squat * SQUAT_DROP;
  // Where the hips are pushed forward to reach a planted foot (see `standLegs`).
  let hipZ = 0;
  const legs = ankles
    ? ankles.map((a, i) => reachLeg((i ? 1 : -1) * tw * 0.27 + sway * 0.4, HIP_Y + lift, a, steps![i].tilt))
    : squat > 0.01
      ? [-1, 1].map((k, i) => {
          // The feet stay down, a little apart; the knees go forward. Eased in from the legs as they hang.
          const hang = leg(k, i ? p.legR : p.legL, lift);
          const down = reachLeg(k * tw * 0.27 + sway * 0.4, HIP_Y + lift, new THREE.Vector3(k * (tw * 0.27 + squat * 18), ANKLE_Y, squat * 10), 0);
          const w = smoother(clamp(squat / 0.2));
          return { h: hang.h.clone().lerp(down.h, w), kn: hang.kn.clone().lerp(down.kn, w), f: hang.f.clone().lerp(down.f, w), tilt: 0 };
        })
      : (() => {
        // Standing, a lifted or planted foot puts the weight on the other one (see `standLegs`).
        const st = standLegs([leg(-1, p.legL, lift), leg(1, p.legR, lift)], p, tw, lift, unit, sit);
        sway += st.shift;
        lift += st.drop;
        hipZ = st.hipZ;
        p = { ...p, lean: p.lean + st.lean };
        return st.legs;
      })();
  if (long) {
    // The legs in the torso's own space (the body is moved by `sway` and `lift` and leans on its hips).
    const toBody = new THREE.Matrix4()
      .makeTranslation(0, HIP_Y, 0)
      .multiply(new THREE.Matrix4().makeRotationX(-rad(p.lean)))
      .multiply(new THREE.Matrix4().makeTranslation(-sway, -(lift + HIP_Y), -hipZ));
    const inBody = legs.map((g) => [g.h, g.kn, g.f].map((v) => v.clone().applyMatrix4(toBody)));
    const swing = going ? going.on * 7 * Math.sin(going.phase * Math.PI * 4 - 1.4) : 0;
    // Seated, where the seat's top is in the body's own units: the figure was lifted onto it (or not, on a low one).
    const seatTop = (seatAt && seatAt[1] > 0 ? seatAt[1] : seat) / unit - rawPos[1] / unit - lift;
    const knee = inBody[0][1].clone().add(inBody[1][1]).multiplyScalar(0.5);
    drapeOver(torso, torsoRest, inBody, 27 * limbW, HIP_Y + 30, swing, sit > 0.01 ? { sit, seatTop, knee } : undefined);
  }
  // The neck runs from inside the collar to inside the chin, so neither end shows.
  const neckFrom = NECK - 22;
  const neckTo = headPos.y + 12;

  // Secondary motion for long hair / bob and tuft when walking or turning the head.
  const hairSwingX = going ? going.on * 0.09 * Math.sin(going.phase * Math.PI * 4 - 0.8) : 0;
  const hairSwingZ = rad(-p.headTilt * 0.35 - headYaw * 0.18) + (going ? going.on * 0.05 * Math.cos(going.phase * Math.PI * 2) : 0);

  return (
    <group ref={root} position={rawPos as [number, number, number]} rotation={[0, rad(angle), -tilt]} scale={unit}>
      {legs.map((g, i) => (
        <group key={`leg${i}`}>
          <Limb3 points={skirt ? [g.kn.clone().lerp(g.h, 0.25), g.kn, g.f] : bent(g.h, g.kn, g.f)} r={27 * limbW} material={skirt ? mats.skin : mats.trouser} />
          <Boot at={g.f} tilt={g.tilt} k={i ? 1 : -1} mats={mats} kind={shoeFor(s)} />
        </group>
      ))}
      {/* The body over the hips, leaning on them; the head and neck go with it. */}
      <group position={[sway, lift + HIP_Y, hipZ]} rotation={[rad(p.lean), rad(pelvisYaw), rad(bodyRoll)]} scale={[1 + p.squash * 0.45, 1 - p.squash * 0.85, 1 + p.squash * 0.45]}>
      <group ref={body} position-y={-HIP_Y}>
        <Inked geometry={torso} material={torsoMat} ink={8} />
        {(s.outfit === "suit" || s.outfit === "coat") ? (
          <SuitRelief torso={torso} tw={tw} long={long} mats={mats} />
        ) : null}
        {typeof onBody === "function" ? onBody(bodyAt(torso)) : onBody}
        {arms.map((g, i) => {
          const idx = i as 0 | 1;
          const held = heldGrips[idx];
          const palmAt = g.w.clone().addScaledVector(held ? held.dir : g.dir, palmDist);
          return (
            <group key={`arm${i}`}>
              <Arm3 points={bent(g.a, g.e, g.w)} r={22.5 * limbW} shoulderR={28 * limbW} material={mats.sleeve} />
              {shirtCuff ? <ShirtCuff at={g.w} dir={g.dir} r={18.5 * limbW} material={mats.cuff} /> : null}
              <group
                ref={(o) => {
                  marks.current[idx] = o;
                }}
                position={palmAt}
                quaternion={held ? held.turn : new THREE.Quaternion().setFromUnitVectors(DOWN_Y, g.dir.clone().normalize())}
              />
              <Hand
                at={palmAt}
                dir={g.dir}
                k={i ? 1 : -1}
                skin={mats.skin}
                hand={handPoses[idx]}
                turnIn={restTurns[idx]}
                rotOffset={palmRotOffsets[idx]}
                palm={palmNormals[idx]}
                wrist={rad((idx ? p.armR : p.armL).wrist ?? 0)}
                grip={held?.grip}
                frame={held?.turn}
              />
            </group>
          );
        })}
        {renderedHelds.map((rh, hi) => (
          <HeldPiece
            key={`held${hi}`}
            item={rh.item}
            at={rh.at}
            worldAt={rh.worldAt}
            rotZ={rh.rotZ}
            rotY={rh.rotY}
            rotX={rh.rotX}
            edgeMat={mats.inkEdge}
          />
        ))}
      {neck > 0 ? (
        <Inked geometry={NECK_GEO} material={mats.skin} position={[0, (neckFrom + neckTo) / 2, -6]} scale={[42, neckTo - neckFrom, 34]} ink={7 / 42} />
      ) : null}
      <group position={headPos} rotation={[rad(headPitch + sheetPitch), rad(headYaw - pelvisYaw * 0.7), rad(-p.headTilt - bodyRoll * 0.35)]}>
        <group
          ref={(o) => {
            marks.current[2] = o;
          }}
        />
        <Inked geometry={skull} material={mats.skin} ink={11} />
        <mesh geometry={decal} material={faceMat} receiveShadow />
        {beard ? <Inked geometry={beard} material={mats.beard} ink={6} cut /> : null}
        {(s.hair === "long" || s.hair === "bob" || !showEars ? [] : [-1, 1]).map((k) => {
          const [e, inner] = k > 0 ? ears.R : ears.L;
          return (
            <group key={k} position={[k * W * 0.5 * 0.96, H * 0.37, -8]} rotation-y={k * rad(58)} scale={1.12}>
              <InkedFlat geometry={e} material={mats.ear} ink={7} />
              <mesh geometry={inner} material={mats.earIn} position-z={14.5} scale={[0.86, 0.86, 1]} />
            </group>
          );
        })}
        <Inked geometry={BALL} material={mats.nose} position={[0, H * 0.35, W * 0.5 * DEPTH + 12]} scale={[31 * s.noseSize, 31 * s.noseSize * 0.92, 27 * s.noseSize]} ink={8 / (31 * s.noseSize)} />
        {tuft && s.hat === "none" ? (
          <group rotation={[hairSwingX * 0.5, 0, hairSwingZ * 0.6]}>
            <InkedFlat geometry={tuft} material={mats.hair} position={[0, 0, -8]} ink={9} />
          </group>
        ) : null}
        {s.hair === "long" || s.hair === "bob" ? (
          <group position={[0, H * 0.55, 0]} rotation={[0.06 + Math.abs(hairSwingX) * 0.8, 0, hairSwingZ]} >
            <group position={[0, -H * 0.55, 0]}>
              <HairCurtain long={s.hair === "long"} material={mats.hairBack} />
            </group>
          </group>
        ) : null}
        {s.hair === "bald"
          ? [-1, 1].map((k) => <Inked key={`b${k}`} geometry={BALL} material={mats.hair} position={[k * W * 0.5 * 0.97, H * 0.56, -6]} scale={[18, 40, 24]} ink={8 / 18} />)
          : null}
        {s.hair === "curly" && s.hat === "none"
          ? Array.from({ length: 6 }, (_, i) => {
              // The card's curls round the crown, front and back.
              const a = lerp(-1.25, 1.25, i / 5);
              const x = Math.sin(a) * W * 0.5 * 0.98;
              const y = H * 0.55 + Math.cos(a) * H * 0.43;
              const r = Math.sqrt(Math.max(0, (W * 0.55) ** 2 - x * x - (y - H * 0.55) ** 2 * 0.25));
              return [1, -1].map((side) => (
                <Inked key={`c${i}${side}`} geometry={BALL} material={mats.hair} position={[x, y, side * r * DEPTH * 0.55]} scale={[48, 46, 40]} ink={8 / 40} />
              ));
            })
          : null}
        {moustache ? <InkedFlat geometry={moustache} material={mats.hair} position={[0, 0, (W / 2) * DEPTH + 9]} ink={6} /> : null}
        {s.glasses ? <Glasses material={mats.frames} /> : null}
        {/* Built anew for each kind of hat: none of one hat's parts is reused for another's. */}
        {s.hat !== "none" ? <Hat key={s.hat} s={s} mats={mats} /> : null}
        {hair ? <Inked geometry={hair} material={mats.hairCut} ink={9} cut /> : null}
        {s.hair === "bun" ? <Inked geometry={BALL} material={mats.hair} position={[0, H + 22, -40]} scale={[56, 50, 52]} ink={9 / 50} /> : null}
        {onHead}
      </group>
      </group>
      </group>
    </group>
  );
};

type TorsoSize = { rx: number; rz: number };
const torsoSize = (g: THREE.BufferGeometry, y: number): TorsoSize | null => g.userData.size(y);

/** Where a figure's clothes are, for pieces worn on them (`onBody` as a function). Design units, body space. */
export type BodyAt = {
  /** How far the front of the clothes is at height `y`, `x` across (0 if out of them). */
  front: (y: number, x?: number) => number;
  /** Half the clothes' width at height `y`. */
  half: (y: number) => number;
};
const bodyAt = (torso: THREE.BufferGeometry): BodyAt => ({
  front: (y, x = 0) => {
    const t = torsoSize(torso, y);
    return t ? t.rz * Math.sqrt(Math.max(0, 1 - (x / t.rx) ** 2)) : 0;
  },
  half: (y) => torsoSize(torso, y)?.rx ?? 0,
});

/**
 * Whether a ball of radius `r` at `p` goes into the torso (and the skirt or coat it carries), which is an oval at
 * every height.
 */
function intoTorso(g: THREE.BufferGeometry, p: THREE.Vector3, r: number) {
  const size = torsoSize(g, p.y);
  if (!size) return false;
  return (p.x / (size.rx + r)) ** 2 + (p.z / (size.rz + r)) ** 2 < 1;
}

/**
 * A long garment (dress, robe, coat) made to keep the legs inside it: at each height below the hips its front and its
 * back go out as far as a leg there needs, and the hem swings a little after the steps. `base` is the garment at rest;
 * `legs` are the legs' joints in the torso's own space.
 */
/**
 * Long clothes (coat, robe, dress) over the legs. `seated`: the cloth goes forward over the lap to the knees and hangs
 * in front of the shins; what is behind the seat's front edge stops on the seat's top. Hanging straight from the hips,
 * a seated coat, robe or dress went down through the seat and the chair (short 15, 2026-12-10).
 */
function drapeOver(g: THREE.BufferGeometry, base: Float32Array, legs: THREE.Vector3[][], legR: number, hipY: number, swing: number, seated?: { sit: number; seatTop: number; knee: THREE.Vector3 }) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const hem = g.userData.hem as number;
  const rows = new Map<number, [number, number]>();
  const reachAt = (y: number): [number, number] => {
    // The hem's underside narrows to its middle; it takes the reach of the hem's edge, or it would shoot out.
    y = Math.max(y, hem + 22);
    const key = Math.round(y * 10);
    const known = rows.get(key);
    if (known) return known;
    let front = 1;
    let back = 1;
    const size = torsoSize(g, y);
    if (size) {
      for (const leg of legs) {
        for (let i = 0; i + 1 < leg.length; i++) {
          const [a, b] = [leg[i], leg[i + 1]];
          if ((y - a.y) * (y - b.y) > 0 || a.y === b.y) continue;
          const t = (y - a.y) / (b.y - a.y);
          const x = lerp(a.x, b.x, t);
          const z = lerp(a.z, b.z, t);
          // How deep the oval is where the leg is across it.
          const deep = size.rz * Math.sqrt(Math.max(0.08, 1 - (x / size.rx) ** 2));
          front = Math.max(front, (z + legR + 10) / deep);
          back = Math.max(back, (-z + legR + 10) / deep);
        }
      }
    }
    const out: [number, number] = [Math.min(front, 1.9), Math.min(back, 1.9)];
    rows.set(key, out);
    return out;
  };
  // The cloth falls straight from the hips: each height reaches at least the line from the hips through every
  // point a leg pushes out, so a knee or heel bulges the whole panel below the waist, not one ring of it.
  const samples: { y: number; front: number; back: number }[] = [];
  for (let j = 0; j <= 24; j++) {
    const y = lerp(hem + 22, hipY - 4, j / 24);
    const [front, back] = reachAt(y);
    samples.push({ y, front, back });
  }
  const panel = (y: number): [number, number] => {
    let front = 1;
    let back = 1;
    for (const sm of samples) {
      const k = (hipY - y) / (hipY - sm.y);
      front = Math.max(front, 1 + (sm.front - 1) * k);
      back = Math.max(back, 1 + (sm.back - 1) * k);
    }
    return [Math.min(front, 1.9), Math.min(back, 1.9)];
  };
  for (let i = 0; i < pos.count; i++) {
    const x = base[i * 3];
    const y = base[i * 3 + 1];
    const z = base[i * 3 + 2];
    if (y >= hipY) {
      pos.setXYZ(i, x, y, z);
      continue;
    }
    // From the hips down the cloth hangs more freely: the reach of the legs, and a sway that grows to the hem.
    const down = clamp((hipY - y) / (hipY - hem));
    const [front, back] = panel(Math.max(y, hem + 22));
    const hung = z * (z > 0 ? front : back) + swing * down * down;
    if (!seated) {
      pos.setXYZ(i, x, y, hung);
      continue;
    }
    const { sit, seatTop, knee } = seated;
    // How much of the front this point is: 1 down its middle, 0 at the sides and behind.
    const deep = torsoSize(g, Math.max(y, hem + 22))?.rz ?? 1;
    const ahead = smoother(clamp(z / deep));
    // The lap: from just under the waist the front goes out over the thighs to the knees.
    const lap = clamp((hipY - y) / 50);
    const kneeFront = knee.z + legR + 8;
    const zs = Math.max(hung, lerp(hung, kneeFront * ahead, lap));
    // Over the seat (behind its front edge, a little behind the knees) nothing goes under its top.
    // Kept in order a few units over it: all flat on one height, the ink's normals went wild in black spots.
    const ys = zs < knee.z - 20 && y < seatTop + 10 ? seatTop + 2 + 8 * clamp((y - hem) / Math.max(1, seatTop + 10 - hem)) : y;
    pos.setXYZ(i, x, lerp(y, ys, sit), lerp(hung, zs, sit));
  }
  pos.needsUpdate = true;
  weldNormals(g);
}

/** The card's torso outline (puppet.ts `torsoPath`) turned round its middle; oval across. */
function torsoGeometry(tw: number, flare: number, shoulders: number, long: boolean) {
  const ty = 1040 - 524;
  const by = 1040 - (long ? 918 : 826);
  const sw = tw * shoulders * 0.5;
  const bodyH = ty - by;
  const right: number[][] = [
    ...cubic([tw * 0.4 * flare, by - 6], [tw * 0.5 * flare, by - 6], [tw * 0.5 * flare, by + 14], [tw * 0.5 * flare, by + 14], 4),
    ...cubic([tw * 0.5 * flare, by + 14], [tw * 0.52 * flare, by + 60], [tw * 0.56, ty - bodyH * 0.45], [sw, ty - 46], 14).slice(1),
    ...cubic([sw, ty - 46], [sw, ty - 20], [sw * 0.7, ty], [sw * 0.4, ty], 6).slice(1),
  ];
  const pts = [new THREE.Vector2(0.01, by - 14), ...right.map(([x, y]) => new THREE.Vector2(x, y)), new THREE.Vector2(0.01, ty)];
  const g = new THREE.LatheGeometry(pts, 48, Math.PI);
  // Oval across, but deeper up at the chest and the upper back than at the waist: seen from the side, the
  // shoulders are thicker than the neck that comes out of them.
  const depth = (y: number) => {
    const up = clamp((y - (by + bodyH * 0.35)) / (bodyH * 0.5));
    return 0.68 + 0.2 * up * up * (3 - 2 * up);
  };
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) * depth(at.getY(i)));
  g.userData.size = (y: number): TorsoSize | null => {
    let rx = -1;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      if ((y - a.y) * (y - b.y) > 0 || a.y === b.y) continue;
      rx = Math.max(rx, lerp(a.x, b.x, (y - a.y) / (b.y - a.y)));
    }
    return rx > 0 ? { rx, rz: rx * depth(y) } : null;
  };
  g.userData.hem = by - 14;
  // Front half takes the left half of the canvas, the back half the right, both seen straight on.
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const front = pos.getZ(i) >= 0;
    const u = clamp((front ? x : -x) / (tw * 0.75) * 0.5 + 0.5);
    uv[i * 2] = (front ? 0 : 0.5) + u * 0.5;
    uv[i * 2 + 1] = (pos.getY(i) - (1040 - 846 - (long ? 92 : 0))) / (1040 - 514 - (1040 - 846 - (long ? 92 : 0)));
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return weldNormals(g);
}

/** The outfit as the card paints it (puppet.ts `outfit`): front on the left half, back on the right. */
function drawOutfit(c: CanvasRenderingContext2D, s: Look, tw: number, long: boolean) {
  const ty = 524;
  const hipY = 800;
  const by = long ? 918 : 826;
  const bottom = 846 + (long ? 92 : 0);
  const half = c.canvas.width / 2;
  // One half of the canvas covers card x -0.75 tw .. 0.75 tw and card y 514 (top) .. 846 (bottom), as the
  // torso's texture coordinates do.
  const side = (back: boolean) => {
    const kx = half / (tw * 1.5);
    const ky = c.canvas.height / (bottom - 514);
    c.setTransform(kx, 0, 0, ky, (back ? half : 0) + half / 2, -514 * ky);
  };
  c.fillStyle = s.top;
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  for (const back of [false, true]) {
    side(back);
    const full = (y: number, h: number, color: string) => { c.fillStyle = color; c.fillRect(-tw, y, tw * 2, h); };
    const line = (pts: [number, number][], w: number, color = INK) => {
      c.strokeStyle = color; c.lineWidth = w; c.lineCap = c.lineJoin = "round";
      c.beginPath(); c.moveTo(...pts[0]); for (const q of pts.slice(1)) c.lineTo(...q); c.stroke();
    };
    if (s.outfit === "overalls") {
      full(0, ty + 128, s.accent);
      if (back) {
        line([[-tw * 0.25, ty], [tw * 0.2, ty + 140]], 26, s.top);
        line([[tw * 0.25, ty], [-tw * 0.2, ty + 140]], 26, s.top);
      } else {
        c.fillStyle = s.top;
        c.fillRect(-tw * 0.27, ty + 104, tw * 0.54, 90);
        c.fillRect(-tw * 0.29, ty, 26, 130);
        c.fillRect(tw * 0.29 - 26, ty, 26, 130);
        line([[-tw * 0.27, ty + 128], [-tw * 0.27, ty + 104], [tw * 0.27, ty + 104], [tw * 0.27, ty + 128]], 6);
        c.fillStyle = "#ffe9a8";
        for (const k of [-1, 1]) { ell(c, k * (tw * 0.29 - 13), ty + 116, 9, 9); c.fill(); }
        line([[-34, ty + 168], [34, ty + 168]], 5);
        line([[-34, ty + 168], [0, ty + 250], [34, ty + 168]], 5);
      }
    } else if (s.outfit === "tee") {
      if (!back) { full(hipY - 152, 36, s.accent); full(hipY - 122, 6, shade(s.accent, -0.25)); }
      full(hipY - 16, 200, s.bottom);
      full(hipY - 22, 8, INK);
    } else if (s.outfit === "dress") {
      full(hipY - 112, 26, s.accent);
      full(by - 26, 44, s.accent);
      if (!back) {
        c.fillStyle = s.accent;
        c.beginPath(); c.moveTo(-46, ty - 10); c.quadraticCurveTo(0, ty + 74, 46, ty - 10); c.fill();
      }
    } else if (s.outfit === "suit" || s.outfit === "coat") {
      if (!back) {
        // Base shirt V tucked cleanly behind the 3D tie and lapels.
        c.fillStyle = "#fff6e4";
        c.beginPath(); c.moveTo(-40, ty - 10); c.lineTo(40, ty - 10); c.lineTo(4, ty + 116); c.lineTo(-4, ty + 116); c.fill();
        line([[0, ty + 146], [0, by + 20]], 6);
      } else line([[0, ty + 200], [0, by + 20]], 6);
      if (!long) full(hipY - 2, 200, s.bottom);
    } else if (s.outfit === "uniform") {
      full(hipY - 56, 42, s.accent);
      full(hipY - 58, 5, INK);
      full(hipY - 16, 5, INK);
      if (!back) {
        line([[0, ty], [0, hipY - 56]], 6);
        c.lineWidth = 4; c.strokeStyle = INK;
        for (let i = 0; i < 3; i++) for (const k of [-1, 1]) { ell(c, k * 36, ty + 62 + i * 46, 11, 11); c.fillStyle = "#ffe28a"; c.fill(); c.stroke(); }
        c.fillStyle = "#ffe28a"; c.fillRect(-24, hipY - 62, 48, 52); c.strokeRect(-24, hipY - 62, 48, 52);
      }
      full(hipY - 11, 200, s.bottom);
    } else if (s.outfit === "robe") {
      if (!back) {
        line([[-54, ty - 10], [8, ty + 130], [-4, by + 20]], 22, s.accent);
        line([[54, ty - 10], [4, ty + 120]], 22, s.accent);
      }
      full(hipY - 84, 34, s.accent);
      if (!back) line([[10, hipY - 52], [26, hipY + 34]], 18, s.accent);
    }
  }
}

/** How each kind of shoe is shaped: length, the height at the ankle and toe, the sole and how square it is. */
const SHOE: Record<Shoes, { len: number; heel: number; wide: number; ankle: number; toe: number; sole: number; square: number; point: number }> = {
  boot: { len: 132, heel: 44, wide: 1.05, ankle: 96, toe: 40, sole: 17, square: 2.6, point: 0.85 },
  sneaker: { len: 134, heel: 44, wide: 1.06, ankle: 74, toe: 36, sole: 20, square: 2.4, point: 0.8 },
  dress: { len: 138, heel: 42, wide: 0.92, ankle: 66, toe: 28, sole: 10, square: 2.2, point: 1.15 },
  flat: { len: 124, heel: 40, wide: 0.9, ankle: 60, toe: 24, sole: 8, square: 2.2, point: 1.05 },
};

const shoeFor = (s: Look): Shoes =>
  s.shoes ?? (s.outfit === "suit" || s.outfit === "coat" ? "dress" : s.outfit === "dress" || s.outfit === "robe" ? "flat" : s.outfit === "uniform" ? "boot" : "sneaker");

/** A point of the foot's outline, `t` round it from the heel (0) by the outer side; toe ahead (+z). */
function footOutline(t: number, len: number, heel: number, wide: number, point: number) {
  const a = t * Math.PI * 2;
  const c = -Math.cos(a);
  const sn = Math.sin(a);
  // Wider at the ball than the heel; the toe as round (1) or as pointed (more) as the kind.
  const along = Math.sign(c) * Math.abs(c) ** (c > 0 ? point : 0.75);
  const half = (31 + 7 * c - 3 * c * c) * wide;
  return new THREE.Vector2(Math.sign(sn) * Math.abs(sn) ** 0.72 * half, -heel + (along + 1) * 0.5 * len);
}

/**
 * One smooth closed body on the foot's outline: rings from the bottom up, each a superellipse inside the last, so
 * it rounds over at the top and the bottom without a seam. `top(z)` is how high it rises there.
 */
function footBody(len: number, heel: number, wide: number, point: number, square: number, base: number, top: (z: number) => number, under: number, grow = 0) {
  const U = 72;
  const V = 28;
  const mid = -heel + len * 0.46;
  const pos: number[] = [];
  for (let j = 0; j <= V; j++) {
    const v = -1 + (2 * j) / V;
    const r = (1 - Math.abs(v) ** square) ** (1 / square);
    for (let i = 0; i < U; i++) {
      const p = footOutline(i / U, len, heel, wide, point);
      const x = p.x * r + Math.sign(p.x) * grow * r;
      const z = mid + (p.y - mid) * r + Math.sign(p.y - mid) * grow * r;
      const y = v >= 0 ? base + (top(z) - base + grow) * v : base + (under + grow) * v;
      pos.push(x, y, z);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < U; i++) {
      const a = j * U + i;
      const b = j * U + ((i + 1) % U);
      idx.push(a, a + U, b, b, a + U, b + U);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return weldNormals(g);
}

/** A shoe of one piece on a sole a little wider than it, with what its kind adds: laces, a collar, a toe cap. */
const Boot: React.FC<{ at: THREE.Vector3; tilt: number; k: number; mats: Record<string, THREE.Material>; kind: Shoes }> = ({ at, tilt, k, mats, kind }) => {
  const d = SHOE[kind];
  const parts = useMemo(() => {
    const toeEnd = -d.heel + d.len;
    const top = (z: number) => d.toe + (d.ankle - d.toe) * smooth(clamp((toeEnd - 18 - z) / (toeEnd - 18 - 4)));
    const upper = footBody(d.len, d.heel, d.wide, d.point, d.square, d.sole, top, 2);
    const sole = footBody(d.len + 8, d.heel + 4, d.wide * 1.08, d.point, 3, d.sole * 0.5, () => d.sole, d.sole * 0.5);
    return { upper, sole, top };
  }, [kind]);
  useEffect(() => () => { parts.upper.dispose(); parts.sole.dispose(); }, [parts]);
  const toeZ = -d.heel + d.len;
  return (
    // Turned on the ankle (toes down for a positive `tilt`); flat on the ground, its sole sits 6 units up.
    <group position={[at.x, at.y, at.z]} rotation={[rad(tilt), k * 0.1, 0]}>
    <group position-y={6 - ANKLE_Y}>
      <Inked geometry={parts.upper} material={mats.boot} ink={7} />
      <Inked geometry={parts.sole} material={kind === "sneaker" ? mats.soleLight : mats.sole} ink={6} />
      {kind === "sneaker" ? (
        <>
          {/* Laces across the instep, and a padded collar round the ankle. */}
          {[0, 1, 2].map((i) => {
            const z = 24 + i * 17;
            return <Inked key={i} geometry={LACE} material={mats.lace} position={[0, parts.top(z) - 1, z]} rotation-x={0.45} ink={3} />;
          })}
          <Inked geometry={RING} material={mats.welt} position={[0, d.ankle - 6, 0]} scale={[30, 30, 30]} ink={0.15} />
        </>
      ) : null}
      {kind === "boot" ? <Inked geometry={RING} material={mats.welt} position={[0, d.ankle - 4, 0]} scale={[32, 30, 32]} ink={0.15} /> : null}
      {kind === "flat" ? <Inked geometry={BALL} material={mats.accentShoe} position={[0, parts.top(toeZ - 34) + 1, toeZ - 34]} scale={[11, 7, 8]} ink={0.5} /> : null}
    </group>
    </group>
  );
};

/** A padded ring round an ankle: a torus lying flat. */
const RING = new THREE.TorusGeometry(1, 0.24, 20, 48).rotateX(Math.PI / 2);
const LACE = new THREE.CapsuleGeometry(3.6, 26, 6, 12).rotateZ(Math.PI / 2);
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Builds a subdivided 3D strip conformed onto the convex front of the torso so interior faces
 * follow the chest curve instead of cutting chords beneath it.
 */
function curvedChestStrip(
  torso: THREE.BufferGeometry,
  rows: readonly { cy: number; xL: number; xR: number }[],
  thick: number,
  offset: number,
  nu = 8,
) {
  const toY = (cy: number) => 1040 - cy;
  // Subdivide vertically as well so steep chest curves stay smooth.
  const pts: { xL: number; xR: number; y: number }[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    const sub = 4;
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      pts.push({ xL: lerp(a.xL, b.xL, t), xR: lerp(a.xR, b.xR, t), y: toY(lerp(a.cy, b.cy, t)) });
    }
  }
  const last = rows[rows.length - 1];
  pts.push({ xL: last.xL, xR: last.xR, y: toY(last.cy) });

  const nv = pts.length;
  const pos: number[] = [];
  const idx: number[] = [];
  const pushRing = (zOff: number, edgeScale: number) => {
    const start = pos.length / 3;
    for (let j = 0; j < nv; j++) {
      const row = pts[j];
      const xm = (row.xL + row.xR) * 0.5;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const x = lerp(xm, lerp(row.xL, row.xR, u), edgeScale);
        const y = row.y;
        const sz = torsoSize(torso, y);
        const surfZ = sz ? sz.rz * Math.sqrt(Math.max(0.02, 1 - Math.min(0.98, (x / sz.rx) ** 2))) : 0;
        pos.push(x, y, surfZ + zOff);
      }
    }
    return start;
  };
  const back = pushRing(offset - 1, 1);
  const front = pushRing(offset + thick, 0.92);
  const stride = nu + 1;
  // Front (+Z) and back (-Z) faces.
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu; i++) {
      const f0 = front + j * stride + i;
      const f1 = f0 + 1;
      const f2 = f0 + stride;
      const f3 = f2 + 1;
      idx.push(f0, f2, f1, f1, f2, f3);
      const b0 = back + j * stride + i;
      const b1 = b0 + 1;
      const b2 = b0 + stride;
      const b3 = b2 + 1;
      idx.push(b0, b1, b2, b1, b3, b2);
    }
  }
  // Side walls along left (i=0) and right (i=nu).
  for (let j = 0; j < nv - 1; j++) {
    const fl0 = front + j * stride;
    const fl1 = fl0 + stride;
    const bl0 = back + j * stride;
    const bl1 = bl0 + stride;
    idx.push(bl0, bl1, fl0, fl0, bl1, fl1);
    const fr0 = front + j * stride + nu;
    const fr1 = fr0 + stride;
    const br0 = back + j * stride + nu;
    const br1 = br0 + stride;
    idx.push(fr0, fr1, br0, br0, fr1, br1);
  }
  // Top (j=0) and bottom (j=nv-1) caps.
  for (let i = 0; i < nu; i++) {
    const ft0 = front + i;
    const bt0 = back + i;
    idx.push(bt0, ft0, bt0 + 1, ft0, ft0 + 1, bt0 + 1);
    const fb0 = front + (nv - 1) * stride + i;
    const bb0 = back + (nv - 1) * stride + i;
    idx.push(fb0, bb0, fb0 + 1, bb0, bb0 + 1, fb0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return weldNormals(g);
}

/** Subtle 3D relief for suit and coat: white shirt V, tie, lapels and buttons conforming to the chest. */
const SuitRelief: React.FC<{ torso: THREE.BufferGeometry; tw: number; long: boolean; mats: { shirt: THREE.Material; accent: THREE.Material; lapel: THREE.Material } }> = ({ torso, tw, long, mats }) => {
  const parts = useMemo(() => {
    const ty = 524;
    const toY = (cy: number) => 1040 - cy;
    const shirt = curvedChestStrip(torso, [
      { cy: ty + 6, xL: -34, xR: 34 },
      { cy: ty + 64, xL: -20, xR: 20 },
      { cy: ty + 122, xL: -4, xR: 4 },
    ], 2, 1.5);
    const tie = curvedChestStrip(torso, [
      { cy: ty + 10, xL: -13, xR: 13 },
      { cy: ty + 32, xL: -8, xR: 8 },
      { cy: ty + 112, xL: -15, xR: 15 },
      { cy: ty + 138, xL: -1, xR: 1 },
    ], 3.5, 4);
    const lapels = ([-1, 1] as const).map((k) => {
      const span = (a: number, b: number) => (k < 0 ? { xL: -b, xR: -a } : { xL: a, xR: b });
      return curvedChestStrip(torso, [
        { cy: ty + 6, ...span(28, 44) },
        { cy: ty + 48, ...span(18, 64) },
        { cy: ty + 102, ...span(10, 34) },
        { cy: ty + 146, ...span(0, 9) },
      ], 4.5, 5.5);
    });
    const btnY = Array.from({ length: long ? 3 : 2 }, (_, i) => toY(ty + 182 + i * 54));
    const btns = btnY.map((y) => {
      const sz = torsoSize(torso, y);
      const z = sz ? sz.rz * Math.sqrt(Math.max(0.02, 1 - (22 / sz.rx) ** 2)) : 40;
      return [22, y, z + 3] as [number, number, number];
    });
    return { shirt, tie, lapels, btns, tw };
  }, [torso, tw, long]);
  useEffect(() => () => {
    parts.shirt.dispose(); parts.tie.dispose();
    parts.lapels.forEach((l) => l.dispose());
  }, [parts]);
  return (
    <group>
      <Inked geometry={parts.shirt} material={mats.shirt} ink={2.5} />
      <Inked geometry={parts.tie} material={mats.accent} ink={3} />
      {parts.lapels.map((l, i) => <Inked key={i} geometry={l} material={mats.lapel} ink={3} />)}
      {parts.btns.map((pos, i) => (
        <Inked key={i} geometry={BALL} material={mats.accent} position={pos} scale={[8.5, 8.5, 4]} ink={2.5 / 8.5} />
      ))}
    </group>
  );
};

/** Clean inset shirt cuff peeking out of the suit or uniform sleeve, with no outer ring seam. */
const ShirtCuff: React.FC<{ at: THREE.Vector3; dir: THREE.Vector3; r: number; material: THREE.Material }> = ({ at, dir, r, material }) => {
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  return (
    <group position={at.clone().addScaledVector(dir, 3)} rotation={e}>
      <Inked geometry={CYL} material={material} scale={[r, 18, r]} ink={4.5 / r} />
    </group>
  );
};

/** A sphere pushed towards a box across (x, y) and left round in depth: a soft mitten palm. */
const PALM_GEO = (() => {
  const g = new THREE.SphereGeometry(1, 48, 32);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
    const y = p.getY(i);
    // Wider at the knuckles (bottom, -y) than the wrist.
    const w = 21 + (y < 0 ? -y * 2.2 : -y * 0.6);
    p.setXYZ(i, sq(p.getX(i)) * w, sq(y) * 22, p.getZ(i) * 9.5);
  }
  return weldNormals(g);
})();

const NAIL_GEO = new THREE.SphereGeometry(1, 20, 12);
/** A relaxed hand closes more towards the little finger, as a real one does. Index, middle, ring, little. */
const REST_CURL = [0.85, 1, 1.1, 1.22];

/** One digit as a single piece of skin (`hand3d.ts`) with its nail. */
const DigitSkin: React.FC<{ mesh: DigitMesh; skin: THREE.Material; nail: THREE.Material }> = ({ mesh, skin, nail }) => (
  <>
    <Inked geometry={mesh.geometry} material={skin} ink={1.5} />
    <mesh geometry={NAIL_GEO} material={nail} position={mesh.nail.at} quaternion={mesh.nail.turn} scale={mesh.nail.size} />
  </>
);

/** A finger at slot `u`; `angles` (from `grasp.ts`) replaces the pose's curl when it takes something. */
const Finger: React.FC<{ u: number; k: number; bent: number; spread: number; skin: THREE.Material; nail: THREE.Material; angles?: number[] }> = ({ u, k, bent, spread, skin, nail, angles }) => {
  const id = fingerId(u, k);
  // Never quite flat: a hand at rest keeps its fingers a little bent, the last joint following the middle one.
  const b = (0.1 + 0.9 * bent) * REST_CURL[id];
  const a = angles ?? [0.6 * b, 0.95 * b, 0.95 * b * 0.7];
  const base = fingerBase(u, k, spread);
  return (
    <group position={base.at} rotation={base.turn}>
      <DigitSkin mesh={digitMesh(`f${id}`, FINGERS[id], a)} skin={skin} nail={nail} />
    </group>
  );
};

/** The thumb: the same bones `grasp.ts` closes (`thumbPose`), `tip` bending its last one further. */
const Thumb: React.FC<{ k: number; curl: number; skin: THREE.Material; nail: THREE.Material; tip?: number; lift?: number }> = ({ k, curl, skin, nail, tip = 0, lift = 0 }) => {
  const t = thumbPose(k, curl, tip, lift);
  return (
    <group position={t.at} rotation={t.turn}>
      <DigitSkin mesh={digitMesh("thumb", THUMB, t.bend, 0.25)} skin={skin} nail={nail} />
    </group>
  );
};

/** A 3D object in a hand: the solved finger angles, the object's place in the hand's space and its model. */
type HandGrip = { fingers: number[][]; thumb: ThumbGrip; object: THREE.Matrix4; model: React.ReactNode };

/** The card's hand: a rounded palm, four fingers and an opposing thumb. With `grip` they rest on a 3D object. */
const Hand: React.FC<{
  at: THREE.Vector3;
  dir: THREE.Vector3;
  k: number;
  skin: THREE.Material;
  hand: import("./poses").Hand;
  turnIn: number;
  rotOffset?: THREE.Euler | null;
  /** Where the palm has to face, in the figure's space: an exact twist around the forearm, used by grips. */
  palm?: THREE.Vector3 | null;
  /** Radians the hand turns around the forearm, besides the pose's own turn. */
  wrist?: number;
  /** A 3D object held, drawn in this hand's space so the fingers and the object share one frame. */
  grip?: HandGrip | null;
  /** The hand's whole turn, when a grip decides it (the forearm then only reaches the wrist). */
  frame?: THREE.Quaternion | null;
  children?: React.ReactNode;
}> = ({ at, dir, k, skin, hand, turnIn, rotOffset, palm, wrist, grip, frame, children }) => {
  const baseQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  // With a palm normal the twist is solved, not guessed: the palm turns from its rest normal (-Z) to the target.
  let q = baseQ;
  if (frame) {
    q = frame;
  } else if (palm) {
    const n0 = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQ);
    const t = palm.clone().addScaledVector(dir, -palm.dot(dir)).normalize();
    const cross = new THREE.Vector3().crossVectors(n0, t);
    const angle = Math.atan2(cross.dot(dir), n0.dot(t));
    q = baseQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle));
  } else {
    const turnQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * -0.55 * turnIn);
    q = baseQ.multiply(turnQ);
    if (rotOffset) q.multiply(new THREE.Quaternion().setFromEuler(rotOffset));
  }
  if (!frame && !palm && wrist) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wrist));
  const e = new THREE.Euler().setFromQuaternion(q);
  const indexSlot = -1.5 * k;
  const nailMat = nailFor(skin);
  const placed = useMemo(() => {
    if (!grip) return null;
    const p = new THREE.Vector3();
    const r = new THREE.Quaternion();
    grip.object.decompose(p, r, new THREE.Vector3());
    return { p, r };
  }, [grip?.object]);
  return (
    <group position={at} rotation={e}>
      <Inked geometry={PALM_GEO} material={skin} position-y={2} ink={4.5} />
      {grip && placed ? (
        <group position={placed.p} quaternion={placed.r}>
          {grip.model}
        </group>
      ) : null}
      {children}
      {[-1.5, -0.5, 0.5, 1.5].map((u, i) => {
        const points = u === indexSlot ? hand.index : 0;
        const bent = clamp(hand.curl * (1 - points));
        return <Finger key={u} u={u} k={k} bent={bent} spread={grip ? 0 : hand.spread} skin={skin} nail={nailMat} angles={grip?.fingers[i]} />;
      })}
      <Thumb k={k} curl={grip ? grip.thumb.c : hand.curl} tip={grip?.thumb.tip} lift={grip?.thumb.lift} skin={skin} nail={nailMat} />
    </group>
  );
};

const NAILS = new WeakMap<THREE.Material, THREE.Material>();
/** The nails of a skin: lighter and a little pink, with a soft shine. */
function nailFor(skin: THREE.Material) {
  const known = NAILS.get(skin);
  if (known) return known;
  const base = (skin as THREE.MeshToonMaterial).color?.clone() ?? new THREE.Color("#c68e6a");
  const m = paint(`#${base.lerp(new THREE.Color("#f7dcd2"), 0.5).getHexString()}`, { shine: 0.5, gloss: 60, grain: 0.02 });
  NAILS.set(skin, m);
  return m;
}

/** A full beard shell in 3D over the jaw, chin and cheeks, receding smoothly behind the mouth decal. */
function beardGeometry() {
  const g = skullGeometry(5.5, -1.65, 3.3, 96);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cut = new Float32Array(pos.count);
  const w = W / 2;
  const topY = (x: number) => {
    const ax = clamp(Math.abs(x) / (w * 0.95));
    const cheek = lerp(H * 0.34, H * 0.27, smooth(clamp(ax * 2)));
    return lerp(cheek, H * 0.34, smooth(clamp((ax - 0.5) * 2)));
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    cut[i] = topY(x) - y;
    // Recede below the face decal around the mouth so any mouth expression sits cleanly on top.
    const d = Math.hypot(x / 66, (y - H * 0.1) / 44);
    if (d < 1.35 && z > 0) {
      const k = 1 - smooth(clamp((1.35 - d) / 0.55));
      const shrink = lerp(-5.0, 0, k);
      const len = Math.hypot(x, z / DEPTH) || 1;
      pos.setX(i, x + (x / len) * shrink);
      pos.setZ(i, z + (z / len) * shrink);
    }
  }
  g.setAttribute("aCut", new THREE.BufferAttribute(cut, 1));
  return weldNormals(g);
}

// ---------------------------------------------------------------- what the head wears

/** A shell over the skull, `grow` units out, kept where `keep(x, y, z)` is positive: domes, bands, caps. */
function shellOver(grow: number, keep: (x: number, y: number, z: number) => number, scale: readonly [number, number, number] = [1, 1, 1]) {
  const g = skullGeometry(grow, Math.PI, Math.PI * 2, 96);
  g.scale(scale[0], scale[1], scale[2]);
  const pos = g.attributes.position;
  const cut = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) cut[i] = keep(pos.getX(i), pos.getY(i), pos.getZ(i));
  g.setAttribute("aCut", new THREE.BufferAttribute(cut, 1));
  return weldNormals(g);
}

const DOTS = new WeakMap<THREE.BufferGeometry, { at: THREE.Vector3; turn: THREE.Quaternion }[]>();

/** Spots on a cut shell's own surface, well inside what it keeps, each turned to lie flat on it. */
function dotsOn(g: THREE.BufferGeometry, base: number) {
  const known = DOTS.get(g);
  if (known) return known;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const cut = g.attributes.aCut;
  const picked: { at: THREE.Vector3; turn: THREE.Quaternion }[] = [];
  // A fixed scatter: every vertex is tried in a scrambled order and kept when it is far enough from the others.
  for (let n = 0; n < pos.count && picked.length < 18; n++) {
    const i = (n * 7919) % pos.count;
    if (cut.getX(i) < 14 || pos.getY(i) < base + 6) continue;
    const at = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (picked.some((p) => p.at.distanceTo(at) < 52)) continue;
    const normal = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)).normalize();
    picked.push({ at: at.addScaledVector(normal, 0.5), turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal) });
  }
  DOTS.set(g, picked);
  return picked;
}

/** A flat round brim (or band) round the head, `r` across, `h` thick, its middle at `y`. */
const Brim: React.FC<{ r: number; h: number; y: number; z?: number; material: THREE.Material; front?: boolean }> = ({ r, h, y, z = 0, material, front }) => {
  // Built at its real size: a disc scaled flat would stretch its ink into a long line off its edge.
  const g = useMemo(() => {
    const c = front ? new THREE.CylinderGeometry(r, r, h, 48, 1, false, -Math.PI / 2, Math.PI) : new THREE.CylinderGeometry(r, r, h, 64);
    c.scale(1, 1, DEPTH);
    return weldNormals(c);
  }, [r, h, front]);
  useEffect(() => () => g.dispose(), [g]);
  return <Inked geometry={g} material={material} position={[0, y, z]} ink={6} />;
};

/** Long hair and the bob: a curtain behind the head, to the shoulders or the nape (puppet.ts `hairBehind`). */
const HairCurtain: React.FC<{ long: boolean; material: THREE.Material }> = ({ long, material }) => {
  const g = useMemo(() => {
    const w = W / 2;
    const drop = long ? 150 : 24;
    const pts = [
      new THREE.Vector2(w * 1.04, H * 0.62),
      new THREE.Vector2(w * 1.12, H * 0.35),
      new THREE.Vector2(w * 1.15, H * 0.05),
      new THREE.Vector2(w * (long ? 1.18 : 1.12), -drop + 30),
      new THREE.Vector2(w * (long ? 1.1 : 1.02), -drop),
      new THREE.Vector2(w * 0.8, -drop + 6),
    ];
    const c = new THREE.LatheGeometry(pts, 64, Math.PI / 2 - 0.5, Math.PI + 1.0);
    c.scale(1, 1, DEPTH);
    return weldNormals(c);
  }, [long]);
  return <Inked geometry={g} material={material} ink={8} />;
};

type HatProps = { s: Look; mats: { hat: THREE.Material; hatCut: THREE.Material; band: THREE.Material; bandCut: THREE.Material; dark: THREE.Material; accent: THREE.Material; white: THREE.Material; whiteCut: THREE.Material } };

/** The card's hats in volume (puppet.ts `hat`): the same heights, widths and colours. */
const Hat: React.FC<HatProps> = ({ s, mats }) => {
  const w = W / 2;
  const base = H * 0.72;
  const geo = useMemo(() => {
    switch (s.hat) {
      case "cap": return { dome: shellOver(14, (_x, y) => y - (base - 16)) };
      case "beanie": return { dome: shellOver(16, (_x, y) => y - (base - 18)), band: shellOver(17, (_x, y) => Math.min(y - (base - 18), base + 30 - y)) };
      case "helmet": return { dome: shellOver(24, (_x, y) => y - (base - 20), [1.06, 1.02, 1.06]), band: shellOver(25, (_x, y) => Math.min(y - (base + 34), base + 48 - y), [1.06, 1.02, 1.06]) };
      case "straw": return { dome: shellOver(22, (_x, y) => y - (base - 4), [0.9, 1.12, 0.9]), band: shellOver(23, (_x, y) => Math.min(y - (base - 4), base + 34 - y), [0.9, 1.12, 0.9]) };
      case "bandana": return { dome: shellOver(15, (_x, y) => y - (base - 28)) };
      default: return {};
    }
  }, [s.hat]);
  const topHatMap = useMemo(() => {
    if (s.hat !== "topHat") return null;
    return canvasTexture(32, 512, (c) => {
      const yMin = base - 10;
      const yMax = H + 120;
      const split = (1 - (base + 44 - yMin) / (yMax - yMin)) * 512;
      c.fillStyle = s.hatColor;
      c.fillRect(0, 0, 32, 512);
      c.fillStyle = s.accent;
      c.fillRect(0, split, 32, 512 - split);
    });
  }, [s.hat, s.hatColor, s.accent, base]);
  useEffect(() => () => topHatMap?.dispose(), [topHatMap]);
  const topHatMat = useMemo(() => (topHatMap ? paint("#ffffff", { map: topHatMap, grain: 0.15 }) : null), [topHatMap]);
  useEffect(() => () => topHatMat?.dispose(), [topHatMat]);

  const captainMap = useMemo(() => {
    if (s.hat !== "captain") return null;
    return canvasTexture(32, 512, (c) => {
      const yMin = base - 16;
      const yMax = H + 88;
      const split = (1 - (base + 34 - yMin) / (yMax - yMin)) * 512;
      c.fillStyle = "#fff6e4";
      c.fillRect(0, 0, 32, 512);
      c.fillStyle = s.hatColor;
      c.fillRect(0, split, 32, 512 - split);
      c.fillStyle = shade(s.hatColor, -0.35);
      c.fillRect(0, split - 4, 32, 6);
    });
  }, [s.hat, s.hatColor, base]);
  useEffect(() => () => captainMap?.dispose(), [captainMap]);
  const captainMat = useMemo(() => (captainMap ? paint("#ffffff", { map: captainMap, grain: 0.14 }) : null), [captainMap]);
  useEffect(() => () => captainMat?.dispose(), [captainMat]);

  const cut = (g: THREE.BufferGeometry, m: THREE.Material) => <Inked geometry={g} material={m} ink={8} cut />;
  switch (s.hat) {
    case "cap":
      return (
        <>
          {cut(geo.dome!, mats.hatCut)}
          <Inked geometry={CAP_VISOR} material={mats.band} position={[0, base - 20, w * 0.54]} rotation={[0.14, 0, 0]} ink={6} />
        </>
      );
    case "beanie":
      return (
        <>
          {cut(geo.dome!, mats.hatCut)}
          {cut(geo.band!, mats.bandCut)}
          <Inked geometry={BALL} material={mats.white} position={[0, H + 60, -10]} scale={[36, 34, 36]} ink={8 / 34} />
        </>
      );
    case "helmet":
      return (
        <>
          {cut(geo.dome!, mats.hatCut)}
          {cut(geo.band!, mats.bandCut)}
          <Brim r={w * 1.2} h={14} y={base - 22} material={mats.band} />
        </>
      );
    case "topHat":
      return (
        <>
          <Inked geometry={TOP_HAT_BRIM} material={mats.band} position={[0, base - 8, 0]} scale={[1, 1, DEPTH]} ink={6} />
          <Inked geometry={TOP_HAT} material={topHatMat!} scale={[1, 1, DEPTH]} ink={8} />
        </>
      );
    case "straw":
      return (
        <>
          <Brim r={w * 1.42} h={10} y={base - 8} material={mats.band} />
          {cut(geo.dome!, mats.hatCut)}
          {cut(geo.band!, mats.bandCut)}
        </>
      );
    case "bandana":
      return (
        <>
          {cut(geo.dome!, mats.hatCut)}
          {dotsOn(geo.dome!, base).map((d, i) => (
            // White dots lying on the dome, as the card's.
            <mesh key={i} geometry={BALL} material={mats.white} position={d.at} quaternion={d.turn} scale={[10, 10, 3]} />
          ))}
          <Inked geometry={BALL} material={mats.band} position={[-w * 0.85, base + 10, -w * 0.55]} scale={[26, 18, 22]} ink={7 / 18} />
        </>
      );
    case "crown":
      return (
        <>
          <Inked geometry={CROWN} material={mats.hat} position={[0, H - 44, 0]} scale={[1, 1, DEPTH]} ink={8} />
          {Array.from({ length: 5 }, (_, i) => {
            const a = (i / 5) * Math.PI * 2;
            return <Inked key={i} geometry={BALL} material={mats.accent} position={[Math.sin(a) * w * 0.82, H - 44 + 150, Math.cos(a) * w * 0.82 * DEPTH]} scale={[17, 17, 17]} ink={6 / 17} />;
          })}
          <Inked geometry={BALL} material={mats.accent} position={[0, H + 18, w * 0.72 * DEPTH + 4]} scale={[20, 20, 20]} ink={6 / 20} />
        </>
      );
    case "chef":
      return (
        <>
          <Inked geometry={CYL} material={mats.band} position={[0, H - 54 + 60, 0]} scale={[w * 0.72, 120, w * 0.72 * DEPTH]} ink={8 / 60} />
          {([[-0.5, 78, 0], [0.5, 78, 0], [0, 92, 0], [0, 80, -40]] as const).map(([x, r, z], i) => (
            <Inked key={i} geometry={BALL} material={mats.white} position={[x * w, H + 78, z]} scale={[r, r * 0.86, r]} ink={8 / (r * 0.86)} />
          ))}
        </>
      );
    case "captain":
      return (
        <>
          <Inked geometry={CAPTAIN_CROWN} material={captainMat!} scale={[1, 1, DEPTH * 1.03]} ink={8} />
          <Inked geometry={CAPTAIN_VISOR} material={mats.dark} position={[0, base - 16, w * 0.48]} rotation={[0.14, 0, 0]} ink={6} />
          <Inked geometry={CAPTAIN_BADGE_RIM} material={mats.hat} position={[0, base + 12, w * 0.95 * DEPTH * 1.03 + 2]} rotation={[Math.PI / 2, 0, 0]} ink={4} />
          <Inked geometry={CAPTAIN_BADGE} material={mats.accent} position={[0, base + 12, w * 0.95 * DEPTH * 1.03 + 6]} rotation={[Math.PI / 2, 0, 0]} ink={3} />
        </>
      );
    default:
      return null;
  }
};

const CYL = new THREE.CylinderGeometry(1, 1, 1, 64);
/** A rounded brim disc built as a smooth lathe so its ink shell never splits at sharp corners. */
function roundedDisc(r: number, h: number) {
  const hr = h / 2;
  const pts = [
    new THREE.Vector2(0.001, -hr),
    new THREE.Vector2(r - hr, -hr),
    ...Array.from({ length: 7 }, (_, i) => {
      const a = -Math.PI / 2 + (i / 6) * Math.PI;
      return new THREE.Vector2(r - hr + Math.cos(a) * hr, Math.sin(a) * hr);
    }),
    new THREE.Vector2(0.001, hr),
  ];
  return weldNormals(new THREE.LatheGeometry(pts, 64));
}

function roundedVisor(r: number, h: number) {
  const hr = h / 2;
  const pts = [
    new THREE.Vector2(0.001, -hr),
    new THREE.Vector2(r - hr, -hr),
    ...Array.from({ length: 7 }, (_, i) => {
      const a = -Math.PI / 2 + (i / 6) * Math.PI;
      return new THREE.Vector2(r - hr + Math.cos(a) * hr, Math.sin(a) * hr);
    }),
    new THREE.Vector2(0.001, hr),
  ];
  const g = new THREE.LatheGeometry(pts, 48, -Math.PI / 2, Math.PI);
  g.scale(1, 1, DEPTH);
  return weldNormals(g);
}

const CAP_VISOR = roundedVisor((W / 2) * 0.84, 16);
const CAPTAIN_VISOR = roundedVisor((W / 2) * 0.84, 18);
const TOP_HAT_BRIM = roundedDisc((W / 2) * 1.24, 16);
const CAPTAIN_BADGE_RIM = roundedDisc(31, 12);
const CAPTAIN_BADGE = roundedDisc(24, 10);

/** A top hat's crown: seated below the brim over the skull with a rounded top rim and UV-mapped band. */
const TOP_HAT = (() => {
  const w = W / 2;
  const base = H * 0.72;
  const yMin = base - 10;
  const yMax = H + 120;
  const r0 = w * 0.89;
  const r1 = w * 0.93;
  const pts = [
    new THREE.Vector2(0.001, yMin),
    new THREE.Vector2(r0, yMin),
    new THREE.Vector2(r0, base + 44),
    new THREE.Vector2(r1 - 10, yMax - 12),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 5) * (Math.PI / 2);
      return new THREE.Vector2(r1 - 10 + Math.cos(a) * 10, yMax - 12 + Math.sin(a) * 12);
    }),
    new THREE.Vector2(0.001, yMax),
  ];
  const g = new THREE.LatheGeometry(pts, 64);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = 0.5;
    uv[i * 2 + 1] = clamp((pos.getY(i) - yMin) / (yMax - yMin));
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return weldNormals(g);
})();

/** A captain's cap as one continuous flared crown and band: no gap, no internal ink seam. */
const CAPTAIN_CROWN = (() => {
  const w = W / 2;
  const base = H * 0.72;
  const yMin = base - 16;
  const yMax = H + 88;
  const pts = [
    new THREE.Vector2(0.001, yMin),
    new THREE.Vector2(w * 0.94, yMin),
    new THREE.Vector2(w * 0.95, base + 34),
    ...cubic([w * 0.95, base + 34], [w * 1.08, base + 68], [w * 1.2, H + 16], [w * 1.18, H + 44], 16).slice(1).map(([x, y]) => new THREE.Vector2(x, y)),
    ...cubic([w * 1.18, H + 44], [w * 1.15, H + 74], [w * 0.7, yMax], [0.001, yMax], 14).slice(1).map(([x, y]) => new THREE.Vector2(x, y)),
  ];
  const g = new THREE.LatheGeometry(pts, 64);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = 0.5;
    uv[i * 2 + 1] = clamp((pos.getY(i) - yMin) / (yMax - yMin));
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return weldNormals(g);
})();
/** A crown: a band whose top rises to five points. */
const CROWN = (() => {
  const w = W / 2;
  const g = new THREE.CylinderGeometry(w * 0.74, w * 0.7, 1, 120, 8, true);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const a = Math.atan2(pos.getX(i), pos.getZ(i));
    const tip = Math.pow(Math.abs(Math.cos((a * 5) / 2)), 3);
    pos.setY(i, y * (70 + 80 * tip));
    // Points lean out a little.
    const k = 1 + 0.1 * y * tip;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  return weldNormals(g);
})();

/** Round glasses on the face: rims, tinted lenses, the bridge and the arms to the ears (puppet.ts `features`). */
const Glasses: React.FC<{ material: THREE.Material }> = ({ material }) => {
  const gap = W * 0.205;
  const front = (W / 2) * DEPTH + 10;
  const lens = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#c8e8ff", transparent: true, opacity: 0.26, roughness: 0.05, depthWrite: false }), []);
  const ring = useMemo(() => new THREE.TorusGeometry(50, 4.5, 12, 48), []);
  const disc = useMemo(() => new THREE.CircleGeometry(48, 48), []);
  const bridge = useMemo(() => new THREE.TorusGeometry(gap - 50, 4, 8, 24, Math.PI), [gap]);
  return (
    <group position={[0, H * 0.47, 0]}>
      {[-1, 1].map((k) => (
        <group key={k} position={[k * gap, 0, front]}>
          <Inked geometry={ring} material={material} ink={2} />
          <mesh geometry={disc} material={lens} />
          {/* The arm, back over the cheek to the ear. */}
          <mesh geometry={CYL} material={material} position={[k * 52, 4, -60]} rotation={[Math.PI / 2, 0, 0]} scale={[3.5, 120, 3.5]} />
        </group>
      ))}
      <mesh geometry={bridge} material={material} position={[0, 4, front + 2]} />
    </group>
  );
};

/** The card's moustache, in volume, under the nose. */
function moustachePath() {
  const my = -H * 0.245;
  return `M0 ${my - 12} C40 ${my - 26} 78 ${my - 8} 92 ${my + 12} C60 ${my + 18} 26 ${my + 20} 0 ${my + 6} C-26 ${my + 20} -60 ${my + 18} -92 ${my + 12} C-78 ${my - 8} -40 ${my - 26} 0 ${my - 12} Z`;
}
