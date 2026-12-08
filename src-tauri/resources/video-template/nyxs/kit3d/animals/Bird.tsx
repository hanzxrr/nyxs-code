// Birds: a feathered body, and wings of separate feathers that open, beat and fold. Every kind is the same bird
// of length 1 with its own shape (legs, neck, head, bill, tail, comb, webs) and colours.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import { useVideoConfig } from "remotion";
import * as THREE from "three";
import { ContactShadow } from "../shadow";
import { clamp, lerp, pathAt, pathDistance, rnd, smoother, type PathKey, type Vec3 } from "../math";
import { NO_INK } from "../pipeline";
import { blinkAt } from "../poses";
import { shade } from "../puppet";
import { useWorld, useWorldLook } from "../World";
import { DUTY, HOP, HOP_GROUND, halfStep, legTurns, strideOf } from "./steps";
import { featherTexture, furMaterial, type Eye, makeEyes, makeSkeleton, skinnedMeshes } from "./body";
import { hexRgb, skinOf, type Coat, type Joint, type Muscle, type Skin } from "./mesh";
import { furredMeshes, realEyes, realFeatherTexture, type FurSpec } from "./real";
import { REAL_LOOKS } from "./realBirds";
import { BIRD_MODELS } from "./realModels";
import { Rigged } from "./rigged";

/** What makes a kind of bird its own shape. Lengths are shares of the bird's length. */
type Shape = {
  /** Times the legs of a songbird. */
  legSize: number;
  /** Times its body's girth. */
  fat: number;
  /** How much longer its neck is. */
  neck: number;
  /** Times its head's size. */
  headSize: number;
  tailShape: "fan" | "hen" | "cock" | "duck" | "stub" | "long";
  bill: "point" | "cone" | "flat" | "hook";
  billLong: number;
  /** A comb and wattles, this big. */
  comb?: number;
  /** Radians it stands up: an owl sits upright. */
  stance?: number;
  /** Times the length of its wing feathers. */
  wings?: number;
  eyesFront?: boolean;
  webbed?: boolean;
  /** Hops on both feet instead of walking. */
  hops?: boolean;
  /** Rocks from side to side as it walks. */
  waddle?: boolean;
};
export type Look = Shape & {
  size: number; beat: number; top: string; belly: string; breast: string; head: string; wing: string; tips: string; tail: string; beak: string; legs: string; iris: string;
  comb?: number; combColor?: string; ring?: string; face?: string; coat?: Coat;
  /** Real look: the tips of its body feathers lighter (+) or darker (-). */
  edge?: number;
  /** The long feathers of the inner wing, and the row over them: a pigeon's bars, a duck's speculum. */
  secondaries?: string;
  coverts?: string;
};
const SONGBIRD = { legSize: 1, fat: 1, neck: 0, headSize: 1, tailShape: "fan", bill: "point", billLong: 0.8, hops: true } as const;
// Size is its length, in metres, from beak to tail.
const LOOKS = {
  sparrow: { ...SONGBIRD, size: 0.16, beat: 6, top: "#8a6040", belly: "#d9cfc0", breast: "#b9aa98", head: "#7a5238", wing: "#7d5536", tips: "#4a3527", tail: "#5c4231", beak: "#4c4340", legs: "#b08468", iris: "#241814" },
  robin: { ...SONGBIRD, size: 0.16, beat: 6, top: "#7d6b55", belly: "#e6ded0", breast: "#dd6a2c", head: "#7a6852", wing: "#6f5d49", tips: "#54463a", tail: "#675743", beak: "#3d3633", legs: "#7a5a48", iris: "#1d1412" },
  bluebird: { ...SONGBIRD, size: 0.17, beat: 5.5, top: "#3f7fc4", belly: "#f1ece2", breast: "#d98a4a", head: "#3a78bd", wing: "#3772b6", tips: "#24456f", tail: "#2f63a0", beak: "#33302f", legs: "#4a4240", iris: "#1a1412" },
  pigeon: { ...SONGBIRD, hops: false, billLong: 0.85, size: 0.34, beat: 4.6, top: "#8d97a6", belly: "#9aa3b0", breast: "#7b6f92", head: "#6b7687", wing: "#a3acb8", tips: "#4a505c", tail: "#737d8c", beak: "#4a4648", legs: "#c25a55", iris: "#d0702c" },
  crow: { ...SONGBIRD, hops: false, billLong: 1.35, size: 0.46, beat: 3.4, top: "#2f3038", belly: "#33343c", breast: "#31323a", head: "#2b2c34", wing: "#2a2b33", tips: "#202128", tail: "#26272e", beak: "#2a2a2e", legs: "#2e2c30", iris: "#1c1614" },
  gull: { ...SONGBIRD, hops: false, billLong: 1.25, size: 0.56, beat: 2.7, top: "#f1efea", belly: "#faf8f4", breast: "#faf8f4", head: "#faf8f4", wing: "#b9c1ca", tips: "#33363c", tail: "#f4f2ee", beak: "#e6a52e", legs: "#e0a06a", iris: "#e2c552" },
  hen: {
    legSize: 0.82, fat: 1.28, neck: 0.05, headSize: 0.92, tailShape: "hen", bill: "cone", billLong: 0.75, comb: 1,
    size: 0.46, beat: 6, top: "#a8552a", belly: "#8f4522", breast: "#b25c2c", head: "#b8642e", wing: "#9a4c26", tips: "#5e2e18", tail: "#3d2a22", beak: "#e8c26a", legs: "#e6b84c", iris: "#d9902a", combColor: "#d8322a",
  },
  rooster: {
    legSize: 1.0, fat: 1.18, neck: 0.09, headSize: 0.95, tailShape: "cock", bill: "cone", billLong: 0.8, comb: 1.7,
    size: 0.62, beat: 6, top: "#8e2a1c", belly: "#2b2326", breast: "#2b2326", head: "#d9822c", wing: "#9a3420", tips: "#1f3a33", tail: "#1d2b2a", beak: "#e8c26a", legs: "#e6b84c", iris: "#e0a030", combColor: "#d8282a",
  },
  chick: {
    legSize: 0.92, fat: 1.12, neck: -0.02, headSize: 1.4, tailShape: "stub", bill: "cone", billLong: 0.6, wings: 0.38,
    size: 0.11, beat: 9, top: "#f4d24a", belly: "#f8e27a", breast: "#f8de6e", head: "#f6d650", wing: "#ecc23e", tips: "#e2b032", tail: "#ecc23e", beak: "#e8a23a", legs: "#e8a23a", iris: "#1a1412",
  },
  duck: {
    legSize: 0.55, fat: 1.08, neck: 0.07, headSize: 1.0, tailShape: "duck", bill: "flat", billLong: 1.25, webbed: true, waddle: true,
    size: 0.58, beat: 5.5, top: "#8a8f96", belly: "#c9c7c2", breast: "#7a3e2a", head: "#2f6b3e", wing: "#8d8478", tips: "#3a3f63", tail: "#2a2b30", beak: "#d9c24a", legs: "#e8842c", iris: "#2a1a14", ring: "#f2f0ea",
  },
  "white duck": {
    legSize: 0.55, fat: 1.12, neck: 0.07, headSize: 1.0, tailShape: "duck", bill: "flat", billLong: 1.2, webbed: true, waddle: true,
    size: 0.6, beat: 5.5, top: "#f4f1ea", belly: "#faf8f2", breast: "#f7f4ee", head: "#f7f4ee", wing: "#eeebe4", tips: "#e2ded6", tail: "#f2efe8", beak: "#f0a030", legs: "#f0902c", iris: "#2a1a14",
  },
  duckling: {
    legSize: 0.62, fat: 1.12, neck: 0.0, headSize: 1.35, tailShape: "stub", bill: "flat", billLong: 0.85, wings: 0.38, webbed: true, waddle: true,
    size: 0.14, beat: 9, top: "#e8c43a", belly: "#f6e27a", breast: "#f4dc66", head: "#f0cc44", wing: "#ddb534", tips: "#c99e2c", tail: "#ddb534", beak: "#e89a3a", legs: "#e8923a", iris: "#1a1412",
  },
  goose: {
    legSize: 0.72, fat: 1.15, neck: 0.4, headSize: 0.95, tailShape: "duck", bill: "flat", billLong: 1.1, webbed: true, waddle: true,
    size: 0.85, beat: 4, top: "#ecebe6", belly: "#f6f5f1", breast: "#f2f1ec", head: "#f2f1ec", wing: "#dddcd6", tips: "#c9c7c0", tail: "#e6e5df", beak: "#f09a2a", legs: "#f0902c", iris: "#3a6ab0",
  },
  owl: {
    legSize: 0.55, fat: 1.25, neck: -0.03, headSize: 1.32, tailShape: "fan", bill: "hook", billLong: 0.55, stance: 0.62, eyesFront: true,
    size: 0.42, beat: 3.2, top: "#8a6a48", belly: "#e6d6bc", breast: "#d8c2a0", head: "#8f6e4a", wing: "#7e5e3e", tips: "#4e3a28", tail: "#6e5236", beak: "#3a3230", legs: "#d8c6a6", iris: "#f0b828", face: "#e8d8bc",
    coat: (p, c, n) => (n[2] > 0.2 && p[1] < 0.5 ? mixRgb(c, hexRgb("#6a4a30"), streaks(p)) : c),
  },
  parrot: {
    legSize: 0.62, fat: 1.0, neck: 0.0, headSize: 1.15, tailShape: "long", bill: "hook", billLong: 1.0, stance: 0.48,
    size: 0.82, beat: 4, top: "#d7262a", belly: "#d02a2c", breast: "#d9262a", head: "#de2a2a", wing: "#2f6fd0", tips: "#1f4aa8", tail: "#c8262c", beak: "#2a2626", legs: "#5a5054", iris: "#f2e6c2", face: "#f4efe8",
  },
} satisfies Record<string, Look>;
export type BirdKind = keyof typeof LOOKS;

const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Short dark marks across the breast. */
const streaks = (p: Vec3) => (Math.sin(p[1] * 140 + Math.sin(p[0] * 60) * 2) > 0.75 ? 0.55 : 0);

type Region = "body" | "head" | "leg";
/** Where a point of a songbird of length 1 goes on this bird. */
function placer(s: Shape) {
  const dy = 0.29 * (s.legSize - 1);
  const headAt: Vec3 = [0, 0.575, 0.175];
  return (v: Vec3, region: Region, x = 1): Vec3 => {
    if (region === "leg") return [v[0] * Math.max(1, s.fat * 0.85), v[1] * s.legSize, v[2]];
    let [px, py, pz] = v;
    if (region === "head") {
      // Its head grows around its middle, and the neck takes it up and ahead.
      px = headAt[0] + (px - headAt[0]) * s.headSize;
      py = headAt[1] + (py - headAt[1]) * s.headSize + s.neck * 0.8;
      pz = headAt[2] + (pz - headAt[2]) * s.headSize + s.neck * 0.42 + (s.headSize - 1) * 0.03;
    } else px *= x;
    return [px, py + dy, pz];
  };
}

/** One bird of length 1, standing, looking to +z. Wings open to the sides. */
function build(c: Look) {
  const at = placer(c);
  const b = (v: Vec3) => at(v, "body", c.fat);
  const h = (v: Vec3) => at(v, "head");
  const l = (v: Vec3) => at(v, "leg");
  const fat = c.fat;
  const head = c.headSize;
  const wing: [Vec3, Vec3, Vec3, Vec3] = ([[0.085, 0.47, 0.08], [0.2, 0.485, 0.02], [0.38, 0.485, 0.1], [0.53, 0.485, 0.06]] as Vec3[]).map((p, i) => (i ? b([0.085 * fat + (p[0] - 0.085) * (c.wings ?? 1), p[1], p[2]]) : b(p))) as [Vec3, Vec3, Vec3, Vec3];
  const joints: Joint[] = [
    { name: "pelvis", at: b([0, 0.38, -0.02]) }, { name: "neck", parent: "pelvis", at: b([0, 0.48, 0.12]) }, { name: "head", parent: "neck", at: h([0, 0.57, 0.17]) }, { name: "jaw", parent: "head", at: h([0, 0.565, 0.24]) },
    { name: "tail", parent: "pelvis", at: b([0, 0.35, -0.2]) },
    ...(["L", "R"] as const).flatMap((s): Joint[] => {
      const k = s === "L" ? 1 : -1;
      const m = (p: Vec3): Vec3 => [p[0] * k, p[1], p[2]];
      return [
        ...wing.slice(0, 3).map((p, i): Joint => ({ name: `wing${i}${s}`, parent: i ? `wing${i - 1}${s}` : "pelvis", at: m(p) })),
        { name: `leg0${s}`, parent: "pelvis", at: m(l([0.055, 0.28, -0.02])) }, { name: `leg1${s}`, parent: `leg0${s}`, at: m(l([0.058, 0.155, -0.05])) }, { name: `leg2${s}`, parent: `leg1${s}`, at: m(l([0.058, 0.022, -0.005])) },
      ];
    }),
  ];
  const beak = c.beak;
  const bill: Muscle[] =
    c.bill === "flat"
      ? [
          { bone: "head", a: h([0, 0.567, 0.245]), b: h([0, 0.55, 0.245 + 0.1 * c.billLong]), ra: 0.03, rb: 0.027, sx: 1.85, sy: 0.42, k: 0.012, color: beak, part: "beak" },
          { bone: "head", a: h([0, 0.553, 0.25 + 0.1 * c.billLong]), ra: 0.012, sx: 1.5, sy: 0.5, k: 0.006, color: shade(beak, -0.3), part: "beak" },
          { bone: "jaw", a: h([0, 0.548, 0.25]), b: h([0, 0.54, 0.24 + 0.092 * c.billLong]), ra: 0.024, rb: 0.022, sx: 1.8, sy: 0.32, k: 0.01, color: shade(beak, -0.1), part: "beak" },
        ]
      : c.bill === "hook"
        ? [
            { bone: "head", a: h([0, 0.585, 0.245]), b: h([0, 0.57, 0.245 + 0.06 * c.billLong]), ra: 0.036, rb: 0.024, sx: 0.85, k: 0.012, color: beak, part: "beak" },
            { bone: "head", a: h([0, 0.57, 0.245 + 0.06 * c.billLong]), b: h([0, 0.52, 0.25 + 0.075 * c.billLong]), ra: 0.024, rb: 0.005, sx: 0.8, k: 0.01, color: beak, part: "beak" },
            { bone: "jaw", a: h([0, 0.545, 0.245]), b: h([0, 0.535, 0.245 + 0.04 * c.billLong]), ra: 0.022, rb: 0.012, sx: 0.9, k: 0.01, color: shade(beak, -0.12), part: "beak" },
          ]
        : [
            { bone: "head", a: h([0, 0.567, 0.258]), b: h([0, 0.553, 0.258 + 0.075 * c.billLong]), ra: c.bill === "cone" ? 0.036 : 0.03, rb: 0.005, sx: 0.85, k: 0.01, color: beak, part: "beak" },
            { bone: "jaw", a: h([0, 0.552, 0.252]), b: h([0, 0.548, 0.252 + 0.066 * c.billLong]), ra: c.bill === "cone" ? 0.025 : 0.021, rb: 0.004, sx: 0.85, k: 0.01, color: shade(beak, -0.12), part: "beak" },
          ];
  const comb: Muscle[] = c.comb
    ? [
        ...[0, 1, 2, 3, 4].map((i): Muscle => ({ bone: "head", a: h([0, 0.655 + Math.sin((i / 4) * Math.PI) * 0.03 * c.comb!, 0.235 - i * 0.03]), b: h([0, 0.672 + Math.sin((i / 4) * Math.PI) * 0.045 * c.comb!, 0.228 - i * 0.03]), ra: 0.017 * c.comb!, rb: 0.012 * c.comb!, sx: 0.5, k: 0.012, color: c.combColor ?? "#d8322a", part: "comb" })),
        { bone: "jaw", a: h([0.014, 0.52, 0.258]), b: h([0.014, 0.47 - 0.02 * c.comb, 0.255]), ra: 0.012 * c.comb, rb: 0.02 * c.comb, sx: 0.6, k: 0.01, color: c.combColor ?? "#d8322a", both: true, part: "comb" },
        { bone: "head", a: h([0.072, 0.55, 0.19]), ra: 0.017, sx: 0.5, k: 0.01, color: "#f4efe6", both: true, part: "comb" },
      ]
    : [];
  const webs: Muscle[] = c.webbed ? [{ bone: "leg2L", a: l([0.058, 0.01, 0.04]), ra: 0.05, sx: 0.95, sy: 0.12, k: 0.012, color: c.legs, both: true }] : [];
  const eye: Eye = c.eyesFront
    ? { at: h([0.043, 0.6, 0.243]), r: 0.032 * head, out: [0.3, 0.05, 0.95], iris: c.iris, pupil: "round", white: c.iris }
    : { at: h([0.05, 0.585, 0.222]), r: 0.021 * head, out: [0.86, 0.1, 0.5], iris: c.iris, pupil: "round", white: c.iris };
  const muscles: Muscle[] = [
    { bone: "pelvis", a: b([0, 0.4, 0.06]), b: b([0, 0.365, -0.12]), ra: 0.135 * fat, rb: 0.1 * fat, sx: 0.92, k: 0.08, color: c.top },
    { bone: "pelvis", a: b([0, 0.385, 0.1]), b: b([0, 0.33, 0.0]), ra: 0.115 * fat, rb: 0.105 * fat, sx: 0.95, k: 0.08, color: c.breast },
    { bone: "pelvis", a: b([0, 0.31 + 0.02 * (fat - 1), 0.0]), b: b([0, 0.315, -0.12]), ra: 0.095 * fat, rb: 0.07 * fat, sx: 0.95, k: 0.07, color: c.belly },
    { bone: "pelvis", a: b([0, 0.355, -0.14]), b: b([0, 0.345, -0.24]), ra: 0.07 * fat, rb: 0.035 * fat, sx: 1.1, k: 0.06, color: c.tailShape === "stub" ? c.top : c.top },
    { bone: "neck", a: b([0, 0.46, 0.11]), b: h([0, 0.54, 0.15]), ra: 0.098 * Math.max(0.8, fat * 0.85), rb: 0.075 * head, k: 0.07, color: c.head },
    { bone: "neck", a: b([0, 0.43, 0.15]), b: h([0, 0.51, 0.185]), ra: 0.075 * Math.max(0.8, fat * 0.85), rb: 0.06 * head, k: 0.06, color: c.breast },
    ...(c.ring ? [{ bone: "neck", a: h([0, 0.5 - c.neck * 0.55, 0.12 - c.neck * 0.3]), ra: 0.067, sy: 0.14, k: 0.004, color: c.ring } as Muscle] : []),
    { bone: "head", a: h([0, 0.575, 0.175]), ra: 0.09 * head, sx: 0.93, k: 0.05, color: c.head },
    { bone: "head", a: h([0, 0.56, 0.215]), ra: 0.058 * head, k: 0.04, color: c.face ?? c.head },
    ...(c.eyesFront ? [{ bone: "head", a: h([0.04, 0.585, 0.21]), ra: 0.06, sx: 0.8, k: 0.03, color: c.face ?? c.head, both: true } as Muscle] : []),
    { bone: "head", a: eye.at, ra: eye.r * 1.07, k: 0.005, color: "#241c1c", both: true, cut: true },
    ...bill,
    ...comb,
    { bone: "wing0L", a: b([0.07, 0.455, 0.07]), b: wing[1], ra: 0.052, rb: 0.032, sy: 0.8, k: 0.05, color: c.wing, both: true },
    { bone: "wing1L", a: wing[1], b: wing[2], ra: 0.031, rb: 0.022, sy: 0.75, k: 0.02, color: c.wing, both: true },
    { bone: "wing2L", a: wing[2], b: wing[3], ra: 0.022, rb: 0.01, sy: 0.7, k: 0.015, color: c.wing, both: true },
    { bone: "leg0L", a: l([0.055, 0.29, -0.02]), b: l([0.058, 0.17, -0.047]), ra: 0.05 * Math.max(1, fat * 0.9), rb: 0.018 * Math.max(1, fat * 0.8), k: 0.035, color: c.belly, both: true },
    { bone: "leg1L", a: l([0.058, 0.165, -0.05]), b: l([0.058, 0.022, -0.005]), ra: 0.0125 * Math.max(1, fat * 0.9), rb: 0.011 * Math.max(1, fat * 0.9), k: 0.008, color: c.legs, both: true },
    ...([[-0.42, 0.085], [0, 0.1], [0.42, 0.085], [Math.PI, 0.055]] as const).map(([a, long]): Muscle => ({ bone: "leg2L", a: l([0.058, 0.014, -0.005]), b: l([0.058 + Math.sin(a) * long, 0.009, -0.005 + Math.cos(a) * long]), ra: 0.0115, rb: 0.006, k: 0.006, color: c.legs, both: true })),
    ...webs,
  ];
  return { joints, muscles, wing, eye, at: b, place: at };
}

type Feather = { bone: string; root: Vec3; /** Degrees in the plane of the wing, from straight out: open, and folded. */ open: number; shut: number; length: number; width: number; lift: number; tone: string; side: 1 | -1; tail?: number; /** Radians a tail feather goes up. */ up?: number; /** Turned on its edge, as a hen's tail stands: radians. */ edge?: number };

function feathersOf(c: Look, wing: [Vec3, Vec3, Vec3, Vec3], at: (v: Vec3) => Vec3): Feather[] {
  const out: Feather[] = [];
  const along = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const w = c.wings ?? 1;
  for (const side of [1, -1] as const) {
    const s = side > 0 ? "L" : "R";
    const put = (bone: string, p: Vec3, f: Omit<Feather, "bone" | "root" | "side">) => out.push({ bone: `${bone}${s}`, root: [p[0] * side, p[1], p[2]], side, ...f, length: f.length * w });
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      put("wing2", along(wing[2], wing[3], t), { open: lerp(-82, -22, t), shut: lerp(6, -2, t), length: lerp(0.34, 0.45, Math.sin(t * Math.PI * 0.62)), width: 0.085, lift: -0.002 * i, tone: lerp(0, 1, t) > 0.35 ? c.tips : shade(c.wing, -0.12) });
    }
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.2) / 9;
      put("wing1", along(wing[1], wing[2], t), { open: lerp(-98, -84, t), shut: lerp(-136, -156, t), length: lerp(0.29, 0.32, t), width: 0.088, lift: -0.004, tone: shade(c.secondaries ?? c.wing, i % 2 ? -0.1 : -0.04) });
    }
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.3) / 4;
      put("wing0", along(wing[0], wing[1], t), { open: lerp(-112, -100, t), shut: lerp(16, 0, t), length: 0.25, width: 0.095, lift: 0, tone: shade(c.wing, -0.02) });
    }
    // Rows over them, as scales.
    for (const [row, long] of [[1, 0.17], [2, 0.105]] as const) {
      for (let i = 0; i < 8; i++) {
        const t = (i + 0.4) / 8;
        put("wing1", along(wing[1], wing[2], t), { open: lerp(-100, -82, t), shut: lerp(-130, -152, t), length: long, width: 0.075, lift: 0.011 * row, tone: shade(row === 1 && c.coverts ? c.coverts : c.wing, 0.05 * row + (i % 2 ? 0.02 : -0.02)) });
      }
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.2) / 5;
        put("wing2", along(wing[2], wing[3], t), { open: lerp(-80, -40, t), shut: lerp(12, 2, t), length: long * 0.95, width: 0.07, lift: 0.011 * row, tone: shade(c.wing, 0.04 * row) });
        put("wing0", along(wing[0], wing[1], t), { open: lerp(-110, -100, t), shut: lerp(20, 4, t), length: long, width: 0.08, lift: 0.013 * row, tone: shade(c.wing, 0.06 * row) });
      }
    }
  }
  const tail = (n: number, spread: number, long: number, up: number, width: number, tone: (i: number) => string, edge = 0, from: Vec3 = [0, 0.345, -0.21]) => {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5;
      out.push({ bone: "tail", root: at([from[0] + t * 0.035 * spread, from[1] - Math.abs(t) * 0.012, from[2]]), open: 0, shut: 0, length: long - Math.abs(t) * long * 0.15 * (edge ? -1 : 1), width, lift: 0, tone: tone(i), side: 1, tail: t * spread, up: up + (edge ? t * spread * 0.9 : 0), edge });
    }
  };
  const tone = (i: number) => shade(c.tail, i % 2 ? -0.06 : 0.02);
  if (c.tailShape === "fan") tail(9, 1, 0.33, 0, 0.075, tone);
  else if (c.tailShape === "hen") tail(9, 1.1, 0.25, 0.75, 0.09, tone, Math.PI / 2);
  else if (c.tailShape === "duck") tail(9, 1.2, 0.19, 0.32, 0.075, tone);
  else if (c.tailShape === "long") tail(7, 0.5, 0.95, -0.12, 0.07, (i) => (i % 2 ? c.tail : shade(c.wing, 0.05)), 0.7);
  else if (c.tailShape === "stub") tail(5, 1.4, 0.07, 0.4, 0.06, tone);
  else {
    // A rooster's: a fan, and long sickles over it that arch up and fall back.
    tail(9, 1.1, 0.28, 0.8, 0.09, tone, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const t = i / 5 - 0.5;
      const k = 1 + 0.08 * i;
      let y = 0.36;
      let z = -0.2;
      for (const [up, long] of [[1.3, 0.2], [0.55, 0.22], [-0.25, 0.2], [-0.85, 0.14]] as const) {
        out.push({ bone: "tail", root: at([t * 0.05, y, z]), open: 0, shut: 0, length: long * k, width: 0.072, lift: 0, tone: shade(c.tail, i % 2 ? 0.1 : -0.02), side: 1, tail: t * 0.3, up: up - Math.abs(t) * 0.2, edge: Math.PI / 2 });
        y += Math.sin(up - Math.abs(t) * 0.2) * long * k * 0.9;
        z -= Math.cos(up - Math.abs(t) * 0.2) * long * k * 0.9;
      }
    }
  }
  return out;
}

const skins = new Map<string, Skin[]>();
const FEATHER = new THREE.PlaneGeometry(1, 1, 1, 4).rotateX(-Math.PI / 2).translate(0, 0, -0.5);

/** A bird's feathers on its body, for the real look: short, lying flat, with fluff only at the edges. */
function plumageOf(c: Look, shape: ReturnType<typeof build>): FurSpec {
  const downy = c.tailShape === "stub";
  const k = downy ? 2.6 : 1;
  return {
    length: downy
      ? [["leg1", 0], ["leg2", 0], ["jaw", 0], ["leg0", 0.08], ["head", 0.03], ["neck", 0.042], ["wing", 0.04], ["tail", 0.04], ["", 0.052]]
      : [["leg1", 0], ["leg2", 0], ["jaw", 0], ["leg0", 0.022], ["head", 0.006], ["neck", 0.009], ["wing", 0.007], ["tail", 0.008], ["", 0.011]],
    density: downy ? 520 : 380,
    comb: downy ? 0.8 : 2.6,
    shells: downy ? 18 : 8,
    root: downy ? 0.75 : 0.82,
    clump: 30,
    roughness: 0.82,
    sheen: 0.12,
    bare: [
      { at: shape.eye.at, r: shape.eye.r * 1.12, soft: shape.eye.r * 0.7 },
      { at: [-shape.eye.at[0], shape.eye.at[1], shape.eye.at[2]], r: shape.eye.r * 1.12, soft: shape.eye.r * 0.7 },
    ],
    // Bigger birds have more feathers for their length.
    plumage: downy ? undefined : { scale: 30 * (c.size / 0.16) ** 0.3, edge: c.edge ?? -0.25 },
  };
}

function birdBody(kind: BirdKind, real: boolean) {
  const c: Look = real ? { ...LOOKS[kind], ...REAL_LOOKS[kind] } : LOOKS[kind];
  const shape = build(c);
  const parts = c.comb ? ["body", "beak", "comb"] : ["body", "beak"];
  const key = `${kind}|${real}`;
  const had = skins.get(key) ?? parts.map((part) => skinOf(shape.joints, shape.muscles, part, c.top, part === "body" ? 0.0135 : 0.006, part === "body" ? c.coat : undefined));
  skins.set(key, had);
  const { root, bones, skeleton } = makeSkeleton(shape.joints);
  const headAt = shape.joints.find((j) => j.name === "head")!.at;
  const dispose: { dispose: () => void }[] = [];
  let eyes: { eye: THREE.Object3D; lid: THREE.Object3D }[];
  let material: THREE.Material;
  if (real) {
    dispose.push(...furredMeshes(root, skeleton, shape.joints, had.map((skin, i) => ({ skin, bare: parts[i] !== "body" })), plumageOf(c, shape), 1, 0.5));
    eyes = realEyes(bones.get("head")!, headAt, { ...shape.eye, white: shape.eye.iris }, shade(c.face ?? c.head, -0.35), dispose, 0.82);
    material = new THREE.MeshStandardMaterial({ map: realFeatherTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.72 });
  } else {
    const fur = furMaterial(120, 0.12);
    dispose.push(fur, ...skinnedMeshes(root, skeleton, had, fur));
    eyes = makeEyes(bones.get("head")!, headAt, shape.eye, c.face ?? c.head, dispose);
    material = new THREE.MeshToonMaterial({ map: featherTexture(), alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, gradientMap: fur.gradientMap });
  }
  const list = feathersOf(c, shape.wing, shape.at);
  const feathers = new THREE.InstancedMesh(FEATHER, material, list.length);
  // A chick's wings are stubs of down: no feathers of their own.
  feathers.visible = !(real && c.tailShape === "stub");
  const tone = new THREE.Color();
  list.forEach((f, i) => feathers.setColorAt(i, tone.set(f.tone)));
  feathers.layers.set(NO_INK);
  feathers.castShadow = feathers.receiveShadow = true;
  feathers.frustumCulled = false;
  root.add(feathers);
  dispose.push(material, feathers);
  const joints = new Map(shape.joints.map((j) => [j.name, j.at]));
  return { root, bones, eyes, feathers, list, joints, shape, dispose: () => dispose.forEach((x) => x.dispose()) };
}

export type BirdAction = "stand" | "eat";
export type BirdProps = {
  kind?: BirdKind;
  position?: Vec3;
  /** In the air it flies, over the ground it hops or walks; it folds its wings where it stops. */
  path?: readonly PathKey[];
  /** Degrees: 0 looks at the usual camera, 90 to the right. With a path it looks where it goes. */
  turn?: number;
  /** "eat" pecks. */
  action?: BirdAction;
  /** Where the head turns, degrees: to its left, and up. */
  look?: readonly [number, number];
  /** 0..1, or a function of the frame: sings. */
  mouth?: number | ((frame: number) => number);
  /** On the water at `position` (or along `path`): it floats and paddles. */
  swim?: boolean;
  /** 0..1 how much it glides instead of beating its wings. */
  glide?: number;
  /** Times its natural size. */
  size?: number;
  seed?: number;
  shadow?: boolean;
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** A bird that stands, hops or walks, pecks, sings, swims and flies. In the real look, a model of the kind if there is one. */
export const Bird: React.FC<BirdProps> = (props) => {
  const model = useWorldLook() === "real" ? BIRD_MODELS[props.kind ?? "sparrow"] : undefined;
  if (!model) return <DrawnBird {...props} />;
  const { position, path, turn, action, size, seed, shadow } = props;
  return <Rigged spec={model} position={position} path={path} turn={turn} doing={action === "eat" ? "eat" : "stand"} size={size} seed={seed} shadow={shadow} canFly />;
};

const DrawnBird: React.FC<BirdProps> = ({ kind = "sparrow", position = [0, 0, 0], path, turn = 0, action = "stand", look = [0, 0], mouth = 0, glide = 0, swim = false, size = 1, seed = 1, shadow = true }) => {
  const { frame } = useWorld();
  const { fps } = useVideoConfig();
  const c: Look = LOOKS[kind];
  const real = useWorldLook() === "real";
  const body = useMemo(() => birdBody(kind, real), [kind, real]);
  const shape: Shape = c;
  useEffect(() => () => body.dispose(), [body]);
  const scale = c.size * size;

  let at: Vec3 = path?.[0]?.pos ?? position;
  let heading = (turn * Math.PI) / 180;
  let fly = 0;
  const flies = (v: Vec3, y: number) => Math.hypot(...v) > scale * 5 || Math.abs(v[1]) > scale * 1.2 || (y > scale * 0.3 && Math.hypot(...v) > scale * 0.7);
  let climb = 0;
  let bank = 0;
  let gone = 0;
  let pace = 0;
  /** Steps of a walk, counted so that each takes as far as a foot goes back on the ground. */
  let steps = 0;
  if (path && path.length > 1) {
    at = pathAt(path, frame);
    const end = path[path.length - 1].at;
    const move = (f: number): Vec3 => {
      const g = clamp(f, path[0].at, end);
      const a = pathAt(path, g - 0.5);
      const b = pathAt(path, g + 0.5);
      return [(b[0] - a[0]) * fps, (b[1] - a[1]) * fps, (b[2] - a[2]) * fps];
    };
    const around = (from: number, to: number) => {
      let v: Vec3 = [0, 0, 0];
      for (let k = from; k <= to; k++) {
        const m = move(frame + k);
        v = [v[0] + m[0], v[1] + m[1], v[2] + m[2]];
      }
      const n = to - from + 1;
      return [v[0] / n, v[1] / n, v[2] / n] as Vec3;
    };
    let v = around(-4, 4);
    for (let f = frame; Math.hypot(v[0], v[2]) < 1e-3 && f > path[0].at; f -= 3) v = move(f - 3);
    if (Math.hypot(v[0], v[2]) > 1e-3) heading = Math.atan2(v[0], v[2]);
    const before = around(-10, -4);
    const after = around(4, 10);
    if (Math.hypot(before[0], before[2]) > 0.2 && Math.hypot(after[0], after[2]) > 0.2) {
      const d = Math.atan2(after[0], after[2]) - Math.atan2(before[0], before[2]);
      bank = clamp(Math.atan2(Math.sin(d), Math.cos(d)) * 1.2, -0.7, 0.7);
    }
    // Faster than it can walk, going up or down, or moving in the air: it flies. Looked at around the frame, so it opens its wings in time.
    for (let k = -5; k <= 5; k++) {
      const m = move(frame + k);
      fly += flies(m, pathAt(path, frame + k)[1]) ? 1 / 11 : 0;
    }
    fly = swim ? 0 : smoother(fly);
    climb = clamp(Math.atan2(v[1], Math.hypot(v[0], v[2]) + 0.4), -0.8, 0.9);
    pace = Math.hypot(...move(frame)) / scale;
    gone = pathDistance(path, frame) / scale;
    let last = pathDistance(path, path[0].at) / scale;
    for (let f = path[0].at; f < frame; f++) {
      const to = Math.min(f + 1, frame);
      const now = pathDistance(path, to) / scale;
      steps += (now - last) / strideOf(((now - last) / (to - f)) * fps, shape.legSize);
      last = now;
    }
  }
  const walking = (1 - fly) * smoother(pace / 0.4);

  useFrame(() => {
    const t = frame / 30 + seed * 2.3;
    const turnOf = (name: string, x: number, y = 0, z = 0) => body.bones.get(name)!.rotation.set(x, y, z);
    const hops = (shape.hops ?? false) && !swim;
    const hipY = 0.38 + 0.29 * (shape.legSize - 1);
    // A hop: still on the ground for a while, then through the air to the next place. The body keeps to that, not
    // to the even speed of the path, so the feet never slide.
    const hop = frac(gone / HOP);
    const air = hops && hop > HOP_GROUND ? (hop - HOP_GROUND) / (1 - HOP_GROUND) : 0;
    const shift = hops ? (smoother(air) - hop) * HOP * walking : 0;
    const up = swim ? 0 : hops ? Math.sin(Math.PI * air) * 0.13 * walking : (1 - Math.cos(steps * Math.PI * 4)) * 0.006 * walking;
    const wave = t * c.beat * Math.PI * 2;
    const beating = fly * (1 - glide * clamp(0.5 + 0.9 * Math.sin(t * 0.9 + seed)));
    const stroke = Math.sin(wave);
    // Real birds feed in bouts: the head stays low and pecks quickly, then comes up to look round.
    const bout = smoother(clamp(0.8 + 1.6 * Math.sin(t * 0.7 + seed)));
    const tap = Math.max(0, Math.sin(t * 10.5)) ** 3;
    const feeding = real ? bout * (0.72 + 0.28 * tap) : Math.max(0, Math.sin(t * 2.1 + Math.sin(t * 0.7) * 2)) ** 6;
    const peck = action === "eat" ? (1 - fly) * (1 - walking) * feeding : 0;
    // Drawn, the head nods; real, the body tips over and the neck reaches down until the bill is on the ground.
    const reach = real ? { pitch: 1.0, neck: 0.5, head: 0.12, down: 0.07 } : { pitch: 0.55, neck: 0.95, head: 0.5, down: 0.03 };
    const breath = Math.sin(t * 3.1) * (1 - fly);
    // Upright birds stand so; flying, every bird lies flat.
    const pitch = -(shape.stance ?? 0) * (1 - fly) + fly * (0.52 - climb * 0.75) + peck * reach.pitch - Math.sin(Math.PI * air) * 0.12 * walking;
    // Floating, its belly is under the water; walking, a duck rocks over each foot.
    const sink = swim ? hipY - 0.22 : 0;
    const rock = shape.waddle && !swim ? Math.sin(steps * Math.PI * 2) * 0.17 * walking : 0;
    const pelvisY = hipY + up - sink + (swim ? Math.sin(t * 2.3) * 0.006 : 0) - stroke * 0.035 * beating + breath * 0.002 - peck * reach.down;
    body.bones.get("pelvis")!.position.set(0, pelvisY, -0.02);
    turnOf("pelvis", pitch, 0, -bank * fly + rock);
    // Birds look in jumps: a new place now and then, and still in between.
    const glance = (salt: string) => {
      const n = Math.floor(t * 1.15);
      const k = smoother((t * 1.15 - n) / 0.13);
      return lerp(rnd(salt, seed, n - 1) - 0.5, rnd(salt, seed, n) - 0.5, k) * (1 - fly) * (1 - peck);
    };
    turnOf("neck", -pitch * 0.45 + peck * reach.neck + (hops ? 0 : Math.sin(steps * Math.PI * 4) * 0.16 * walking * (swim ? 0.3 : 1)) - (look[1] * Math.PI) / 360, (look[0] * Math.PI) / 360 + glance("ny") * 0.5);
    turnOf("head", -pitch * 0.5 + peck * reach.head + glance("hx") * 0.3 - (look[1] * Math.PI) / 360, (look[0] * Math.PI) / 360 + glance("hy") * 0.9, glance("hz") * 0.5);
    turnOf("jaw", clamp(typeof mouth === "function" ? mouth(frame) : mouth) * 0.45 + peck * 0.15);
    const flick = Math.max(0, Math.sin(t * 1.7 + seed)) ** 14 * Math.sin(t * 22) * 0.16 * (1 - fly);
    turnOf("tail", -fly * 0.14 + flick + stroke * 0.06 * beating - 0.12 * (1 - fly));
    const open = fly;
    for (const s of ["L", "R"] as const) {
      const k = s === "L" ? 1 : -1;
      // Up it half folds; down it's wide open.
      const bend = beating * Math.max(0, -Math.cos(wave)) * 0.32;
      const rise = lerp(0, lerp(0.16, 0.12 + stroke * 0.78, clamp(beating)), open);
      const b0 = body.bones.get(`wing0${s}`)!;
      // In the plane of the wing first, and then the plane itself turns: down along its side, or up and down to fly.
      b0.rotation.order = "ZXY";
      const w0 = body.shape.wing[0];
      const pelvis = body.joints.get("pelvis")!;
      b0.position.set((w0[0] + 0.066 * (1 - open)) * k, w0[1] - 0.035 * (1 - open) - pelvis[1], w0[2] - pelvis[2] + 0.015 * (1 - open));
      b0.rotation.set(lerp(-0.3, -0.06 - Math.cos(wave) * 0.22 * beating, open), k * lerp(1.22, 0.05 + bend * 0.35, open), k * lerp(-1.22, rise, open));
      turnOf(`wing1${s}`, 0, k * lerp(-2.5, -0.04 - bend * 0.9, open), k * Math.sin(wave - 0.5) * 0.14 * beating);
      turnOf(`wing2${s}`, 0, k * lerp(2.62, 0.06 + bend * 1.0, open), k * Math.sin(wave - 0.95) * 0.3 * beating);
      // Where its foot goes, from where it stands: on the ground it stays while the body goes over it.
      let ahead = 0;
      let lift = 0;
      if (swim) {
        const a = t * 5 + (k > 0 ? 0 : Math.PI);
        ahead = Math.sin(a) * 0.06 * smoother(pace / 0.3) * shape.legSize;
        lift = (Math.cos(a) * 0.02 - sink) * 1;
      } else if (hops) lift = Math.sin(Math.PI * air) * 0.05 * walking;
      else {
        const half = halfStep(pace, shape.legSize);
        const u = frac(steps + (k > 0 ? 0 : 0.5));
        if (u < DUTY) ahead = half * (1 - (2 * u) / DUTY);
        else {
          const v = (u - DUTY) / (1 - DUTY);
          ahead = lerp(-half, half, smoother(v));
          lift = Math.sin(Math.PI * v) * 0.07 * shape.legSize;
        }
        ahead *= walking;
        lift *= walking;
      }
      const legs = legTurns(body.joints, s, pelvisY, pitch, ahead, lift);
      turnOf(`leg0${s}`, lerp(legs[0], 0.75, fly));
      turnOf(`leg1${s}`, lerp(legs[1], -0.2, fly));
      turnOf(`leg2${s}`, lerp(legs[2] + clamp(lift * 12) * 0.5, 0.9, fly));
    }
    body.root.position.set(at[0] + Math.sin(heading) * shift * scale, at[1], at[2] + Math.cos(heading) * shift * scale);
    body.root.rotation.y = heading;
    body.root.scale.setScalar(scale);
    body.root.updateMatrixWorld(true);
    const lid = blinkAt(frame, seed + 5);
    for (const e of body.eyes) e.lid.rotation.x = lerp(1.2, -0.75, lid);

    // Each feather from its bone.
    const inverse = new THREE.Matrix4().copy(body.root.matrixWorld).invert();
    const m = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const q2 = new THREE.Quaternion();
    const q3 = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    body.list.forEach((f, i) => {
      const bone = body.bones.get(f.bone)!;
      const joint = body.joints.get(f.bone)!;
      p.set(f.root[0] - joint[0], f.root[1] - joint[1] + f.lift * lerp(0.6, 1, open), f.root[2] - joint[2]);
      if (f.tail !== undefined) q.setFromAxisAngle(Y, -f.tail * lerp(f.edge ? 0.12 : 0.28, 1.15, open)).multiply(q2.setFromAxisAngle(X, -0.06 - Math.abs(f.tail) * 0.1 * (f.edge ? 0 : 1) + (f.up ?? 0) * (1 - open * 0.6))).multiply(q3.setFromAxisAngle(Z, f.edge ?? 0));
      else {
        // The card points to -z; an angle of 0 points straight out of its side.
        const a = (lerp(f.shut, f.open, open) * Math.PI) / 180;
        q.setFromAxisAngle(Y, -f.side * (Math.PI / 2 + a)).multiply(q2.setFromAxisAngle(X, 0.03 + Math.sin(wave - 1.2) * 0.09 * beating * clamp(f.length * 2)));
      }
      local.compose(p, q, sc.set(f.width, 1, f.length * lerp(0.92, 1, open)));
      m.multiplyMatrices(inverse, bone.matrixWorld).multiply(local);
      body.feathers.setMatrixAt(i, m);
    });
    body.feathers.instanceMatrix.needsUpdate = true;
  }, -6);

  return (
    <>
      <primitive object={body.root} />
      {shadow && !swim ? <ContactShadow position={[at[0], 0, at[2]]} size={scale * 0.4} strength={0.42 * clamp(1 - at[1] / (scale * 3))} /> : null}
    </>
  );
};

const frac = (u: number) => ((u % 1) + 1) % 1;

