// The animals: their bones, muscles, coats and eyes. Metres, looking to +z.
import { clamp, lerp, type Vec3 } from "../math";
import type { Eye } from "./body";
import { hexRgb, type Coat, type Joint, type Muscle } from "./mesh";
import type { Leg, Quadruped } from "./motion";

export type Coats = Record<string, { base: string; parts: Record<string, string>; coat?: Coat }>;

export type Species = Quadruped & {
  /** Muscles with the colours of a coat. */
  muscles: (c: Record<string, string>) => Muscle[];
  parts: readonly string[];
  cell: number;
  coats: Coats;
  eye: Eye;
  /** Strokes of hair: how fine and how strong. */
  fur: { fine: number; strength: number };
  /** Whiskers, from their roots. */
  whiskers?: readonly { from: Vec3; to: Vec3 }[];
};

export const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const step = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
export const noise = (x: number, y: number, z: number) =>
  Math.sin(x * 1.7 + Math.sin(y * 2.3 + z) * 1.3) * Math.sin(y * 1.9 + Math.sin(z * 2.1 - x) * 1.1) * Math.sin(z * 1.5 + Math.sin(x * 2.6 + y * 0.7));

const legJoints = (name: string, parent: string, pts: [Vec3, Vec3, Vec3, Vec3]): Joint[] =>
  ["L", "R"].flatMap((s) =>
    pts.map((p, i) => ({ name: `${name}${i}${s}`, parent: i ? `${name}${i - 1}${s}` : parent, at: (s === "L" ? p : [-p[0], p[1], p[2]]) as Vec3 })),
  );
const legOf = (l: Leg): readonly [string, string, string, string] => {
  const k = l[0] === "F" ? "fore" : "hind";
  return [`${k}0${l[1]}`, `${k}1${l[1]}`, `${k}2${l[1]}`, `${k}3${l[1]}`];
};

// --- dog
const dogFore: [Vec3, Vec3, Vec3, Vec3] = [[0.085, 0.455, 0.2], [0.092, 0.33, 0.125], [0.09, 0.115, 0.155], [0.09, 0.03, 0.172]];
const dogHind: [Vec3, Vec3, Vec3, Vec3] = [[0.08, 0.47, -0.235], [0.092, 0.305, -0.155], [0.088, 0.155, -0.305], [0.088, 0.03, -0.268]];
const DOG: Species = {
  joints: [
    { name: "pelvis", at: [0, 0.52, -0.22] }, { name: "chest", parent: "pelvis", at: [0, 0.52, 0] }, { name: "neck", parent: "chest", at: [0, 0.56, 0.2] },
    { name: "head", parent: "neck", at: [0.0, 0.66, 0.323] }, { name: "jaw", parent: "head", at: [0.0, 0.66, 0.378] },
    { name: "earL", parent: "head", at: [0.0682, 0.77, 0.312] }, { name: "earR", parent: "head", at: [-0.0682, 0.77, 0.312] },
    { name: "tail0", parent: "pelvis", at: [0, 0.565, -0.325] }, { name: "tail1", parent: "tail0", at: [0, 0.59, -0.41] }, { name: "tail2", parent: "tail1", at: [0, 0.64, -0.49] }, { name: "tail3", parent: "tail2", at: [0, 0.71, -0.54] },
    ...legJoints("fore", "chest", dogFore), ...legJoints("hind", "pelvis", dogHind),
  ],
  leg: legOf,
  reach: 0.46,
  pants: 0.22,
  tail: ["tail0", "tail1", "tail2", "tail3"],
  ears: ["earL", "earR"],
  parts: ["body", "jaw", "nose"],
  cell: 0.0098,
  sit: { pelvisDown: 0.335, pelvisBack: 0.02, pitch: 0.95, hindForward: 0.17, neck: 0.5 },
  lie: { down: 0.355 },
  eat: { neck: 1.2, head: 0.1, chest: 0.24, down: 0.12 },
  fur: { fine: 190, strength: 0.16 },
  eye: { at: [0.0473, 0.7447, 0.4143], r: 0.0215, out: [0.42, 0.06, 0.9], iris: "#6b3d1d", pupil: "round", white: "#f4ebe0" },
  muscles: (c) => [
    { bone: "chest", a: [0, 0.47, 0.13], b: [0, 0.505, -0.06], ra: 0.132, rb: 0.112, sx: 0.8, k: 0.06, color: c.top },
    { bone: "chest", a: [0, 0.42, 0.17], b: [0, 0.4, 0.03], ra: 0.075, rb: 0.07, sx: 0.85, k: 0.07, color: c.belly },
    { bone: "pelvis", a: [0, 0.505, -0.05], b: [0, 0.52, -0.2], ra: 0.1, rb: 0.102, sx: 0.84, k: 0.06, color: c.top },
    { bone: "pelvis", a: [0, 0.5, -0.255], ra: 0.102, sx: 0.88, k: 0.06, color: c.top },
    { bone: "chest", a: [0, 0.455, 0.225], ra: 0.085, sx: 0.85, k: 0.06, color: c.bib },
    { bone: "neck", a: [0, 0.53, 0.18], b: [0, 0.64, 0.3], ra: 0.108, rb: 0.088, sx: 0.9, k: 0.07, color: c.top },
    { bone: "neck", a: [0, 0.5, 0.235], b: [0, 0.61, 0.335], ra: 0.066, rb: 0.058, k: 0.06, color: c.bib },
    { bone: "head", a: [0.0, 0.7205, 0.334], ra: 0.0924, sx: 0.94, k: 0.044, color: c.top },
    { bone: "head", a: [0.0374, 0.693, 0.378], ra: 0.055, k: 0.044, color: c.face, both: true },
    { bone: "head", a: [0.0, 0.704, 0.4055], b: [0.0, 0.6842, 0.51], ra: 0.0528, rb: 0.0407, sx: 0.92, k: 0.033, color: c.face },
    { bone: "head", a: [0.0198, 0.6732, 0.488], b: [0.0242, 0.6732, 0.4275], ra: 0.033, rb: 0.033, k: 0.022, color: c.face, both: true },
    { bone: "head", a: [0.033, 0.781, 0.3857], ra: 0.0253, k: 0.0385, color: c.brow, both: true },
    { bone: "head", a: [0.0, 0.7084, 0.543], ra: 0.0226, sx: 1.2, k: 0.006, color: "#1c1718", part: "nose" },
    { bone: "head", a: [0.0473, 0.7447, 0.4209], ra: 0.0225, k: 0.006, color: "#2a1d1a", both: true, cut: true },
    { bone: "earL", a: [0.0726, 0.7777, 0.3043], b: [0.1078, 0.7205, 0.3175], ra: 0.0242, rb: 0.033, sx: 0.62, k: 0.0242, color: c.ear, both: true },
    { bone: "earL", a: [0.1078, 0.7205, 0.3175], b: [0.11, 0.6633, 0.3373], ra: 0.033, rb: 0.0176, sx: 0.55, k: 0.022, color: c.ear, both: true },
    { bone: "jaw", a: [0.0, 0.6479, 0.389], b: [0.0, 0.638, 0.4869], ra: 0.0374, rb: 0.0264, sx: 0.95, k: 0.022, color: c.chin, part: "jaw" },
    { bone: "jaw", a: [0.0, 0.6622, 0.4055], b: [0.0, 0.6578, 0.4913], ra: 0.0176, rb: 0.0165, sx: 1.2, k: 0.0044, color: "#d0656c", part: "jaw" },
    { bone: "chest", a: [0.072, 0.5, 0.165], ra: 0.07, sx: 0.7, k: 0.05, color: c.top, both: true },
    { bone: "fore0L", a: dogFore[0], b: dogFore[1], ra: 0.064, rb: 0.043, sx: 0.85, k: 0.045, color: c.top, both: true },
    { bone: "fore1L", a: dogFore[1], b: dogFore[2], ra: 0.041, rb: 0.026, k: 0.02, color: c.leg, both: true },
    { bone: "fore2L", a: dogFore[2], b: dogFore[3], ra: 0.0265, rb: 0.025, k: 0.015, color: c.sock, both: true },
    { bone: "hind0L", a: [0.072, 0.45, -0.23], b: [0.088, 0.33, -0.165], ra: 0.094, rb: 0.056, sx: 0.66, k: 0.05, color: c.top, both: true },
    { bone: "hind1L", a: dogHind[1], b: dogHind[2], ra: 0.05, rb: 0.024, sx: 0.9, k: 0.03, color: c.leg, both: true },
    { bone: "hind2L", a: dogHind[2], b: dogHind[3], ra: 0.0245, rb: 0.024, k: 0.015, color: c.sock, both: true },
    ...(["fore", "hind"] as const).flatMap((k): Muscle[] => {
      const f = (k === "fore" ? dogFore : dogHind)[3];
      return [
        { bone: `${k}3L`, a: [f[0], 0.028, f[2] + 0.01], b: [f[0], 0.024, f[2] + 0.034], ra: 0.029, rb: 0.026, k: 0.015, color: c.sock, both: true },
        ...[-0.019, -0.0065, 0.0065, 0.019].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.02, f[2] + 0.05 - Math.abs(dx) * 0.5], ra: 0.0125, k: 0.006, color: c.sock, both: true })),
        ...[-0.019, -0.0065, 0.0065, 0.019].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.014, f[2] + 0.062 - Math.abs(dx) * 0.5], b: [f[0] + dx, 0.008, f[2] + 0.07 - Math.abs(dx) * 0.5], ra: 0.0045, rb: 0.002, k: 0.003, color: "#2a2224", both: true })),
      ];
    }),
    { bone: "tail0", a: [0, 0.55, -0.3], b: [0, 0.59, -0.41], ra: 0.038, rb: 0.03, k: 0.04, color: c.top },
    { bone: "tail1", a: [0, 0.59, -0.41], b: [0, 0.64, -0.49], ra: 0.03, rb: 0.027, k: 0.02, color: c.top },
    { bone: "tail2", a: [0, 0.64, -0.49], b: [0, 0.71, -0.54], ra: 0.027, rb: 0.023, k: 0.02, color: c.top },
    { bone: "tail3", a: [0, 0.71, -0.54], b: [0, 0.785, -0.555], ra: 0.023, rb: 0.011, k: 0.02, color: c.tip },
  ],
  coats: {
    golden: { base: "#c98f4e", parts: { top: "#c98f4e", belly: "#e6c490", bib: "#dcb27a", face: "#d8a868", brow: "#c98f4e", ear: "#a8703a", chin: "#e6c490", leg: "#cf9a5a", sock: "#dfba84", tip: "#e6c490" } },
    shepherd: {
      base: "#b27a42", parts: { top: "#b27a42", belly: "#d9b07c", bib: "#c8985c", face: "#3a2c28", brow: "#b27a42", ear: "#4a352c", chin: "#4a3a34", leg: "#bd8850", sock: "#d2a46c", tip: "#33282a" },
      coat: (p, c) => mix(c, hexRgb("#332829"), step(p[1] + noise(p[0] * 30, p[1] * 30, p[2] * 24) * 0.018, 0.5, 0.56) * step(p[2], 0.24, 0.12) * step(Math.abs(p[0]) , 0.16, 0.1)),
    },
    white: { base: "#efe6da", parts: { top: "#efe6da", belly: "#fbf5ec", bib: "#fbf5ec", face: "#f6efe4", brow: "#efe6da", ear: "#c98f4e", chin: "#fbf5ec", leg: "#f3ebe0", sock: "#fbf5ec", tip: "#fbf5ec" }, coat: (p, c) => mix(c, hexRgb("#b5763c"), step(noise(p[0] * 9 + 2, p[1] * 8, p[2] * 7 + 1), 0.12, 0.2) * step(p[1], 0.36, 0.44)) },
    black: { base: "#34302f", parts: { top: "#34302f", belly: "#3e3937", bib: "#f0e9df", face: "#3a3534", brow: "#8a5a34", ear: "#2b2727", chin: "#8a5a34", leg: "#34302f", sock: "#9a683c", tip: "#2b2727" } },
  },
};

// --- cat
const catFore: [Vec3, Vec3, Vec3, Vec3] = [[0.045, 0.205, 0.1], [0.049, 0.145, 0.06], [0.047, 0.052, 0.078], [0.047, 0.015, 0.086]];
const catHind: [Vec3, Vec3, Vec3, Vec3] = [[0.044, 0.215, -0.115], [0.052, 0.135, -0.07], [0.048, 0.066, -0.148], [0.048, 0.015, -0.128]];
const CAT: Species = {
  joints: [
    { name: "pelvis", at: [0, 0.235, -0.105] }, { name: "chest", parent: "pelvis", at: [0, 0.235, 0.005] }, { name: "neck", parent: "chest", at: [0, 0.25, 0.105] },
    { name: "head", parent: "neck", at: [0.0, 0.282, 0.148] }, { name: "jaw", parent: "head", at: [0.0, 0.2704, 0.1805] },
    { name: "earL", parent: "head", at: [0.0371, 0.3458, 0.1573] }, { name: "earR", parent: "head", at: [-0.0371, 0.3458, 0.1573] },
    { name: "tail0", parent: "pelvis", at: [0, 0.25, -0.16] }, { name: "tail1", parent: "tail0", at: [0, 0.265, -0.215] }, { name: "tail2", parent: "tail1", at: [0, 0.3, -0.262] },
    { name: "tail3", parent: "tail2", at: [0, 0.35, -0.288] }, { name: "tail4", parent: "tail3", at: [0, 0.403, -0.288] },
    ...legJoints("fore", "chest", catFore), ...legJoints("hind", "pelvis", catHind),
  ],
  leg: legOf,
  reach: 0.2,
  tail: ["tail0", "tail1", "tail2", "tail3", "tail4"],
  ears: ["earL", "earR"],
  parts: ["body", "jaw", "nose"],
  cell: 0.0046,
  sit: { pelvisDown: 0.15, pelvisBack: 0.0, pitch: 1.0, hindForward: 0.08, neck: 0.5 },
  lie: { down: 0.155 },
  eat: { neck: 1.0, head: 0.25, chest: 0.2, down: 0.06 },
  fur: { fine: 330, strength: 0.15 },
  eye: { at: [0.0284, 0.3087, 0.2037], r: 0.0172, out: [0.34, 0.05, 0.94], iris: "#c9b23a", pupil: "slit", white: "#e9d98a" },
  whiskers: [0, 1, 2, 3].flatMap((i) => [1, -1].map((k) => ({ from: [0.018 * k, 0.277 - i * 0.0035, 0.213 - i * 0.001] as Vec3, to: [(0.082 + (i % 2) * 0.006) * k, 0.288 - i * 0.012, 0.206 - i * 0.004] as Vec3 }))),
  muscles: (c) => [
    { bone: "chest", a: [0, 0.22, 0.07], b: [0, 0.235, -0.02], ra: 0.06, rb: 0.056, sx: 0.8, k: 0.03, color: c.top },
    { bone: "chest", a: [0, 0.195, 0.06], b: [0, 0.195, -0.04], ra: 0.042, rb: 0.044, sx: 0.85, k: 0.035, color: c.belly },
    { bone: "pelvis", a: [0, 0.23, -0.02], b: [0, 0.235, -0.1], ra: 0.056, rb: 0.055, sx: 0.84, k: 0.03, color: c.top },
    { bone: "pelvis", a: [0, 0.226, -0.122], ra: 0.053, sx: 0.88, k: 0.03, color: c.top },
    { bone: "chest", a: [0, 0.21, 0.105], ra: 0.043, sx: 0.85, k: 0.03, color: c.bib },
    { bone: "neck", a: [0, 0.24, 0.09], b: [0, 0.278, 0.138], ra: 0.052, rb: 0.046, sx: 0.92, k: 0.035, color: c.top },
    { bone: "neck", a: [0, 0.222, 0.118], b: [0, 0.262, 0.16], ra: 0.037, rb: 0.033, k: 0.03, color: c.bib },
    { bone: "head", a: [0.0, 0.3075, 0.1573], ra: 0.058, sx: 1.02, sy: 0.94, k: 0.0232, color: c.top },
    { bone: "head", a: [0.0302, 0.2878, 0.1747], ra: 0.0336, k: 0.0255, color: c.cheek, both: true },
    { bone: "head", a: [0.0, 0.2901, 0.1921], b: [0.0, 0.2808, 0.2106], ra: 0.0267, rb: 0.0197, k: 0.0186, color: c.face },
    { bone: "head", a: [0.0122, 0.275, 0.2141], ra: 0.0157, k: 0.0081, color: c.face, both: true },
    { bone: "head", a: [0.0, 0.3122, 0.2014], b: [0.0, 0.2901, 0.2222], ra: 0.0151, rb: 0.0104, k: 0.0162, color: c.top },
    { bone: "head", a: [0.0, 0.2907, 0.2292], ra: 0.0079, sx: 1.25, sy: 0.85, k: 0.0035, color: "#c9707a", part: "nose" },
    { bone: "head", a: [0.0284, 0.3087, 0.2089], ra: 0.0178, k: 0.004, color: "#3a2a24", both: true, cut: true },
    { bone: "earL", a: [0.036, 0.3493, 0.155], b: [0.0487, 0.3968, 0.1526], ra: 0.0244, rb: 0.0041, sx: 0.92, k: 0.0162, color: c.ear, both: true },
    { bone: "earL", a: [0.0383, 0.3539, 0.1782], b: [0.0493, 0.3887, 0.1677], ra: 0.0145, rb: 0.0035, k: 0.007, color: "#d99a8e", both: true, cut: true },
    { bone: "jaw", a: [0.0, 0.2646, 0.1805], b: [0.0, 0.26, 0.2083], ra: 0.0191, rb: 0.0133, k: 0.0093, color: c.chin, part: "jaw" },
    { bone: "jaw", a: [0.0, 0.2704, 0.1898], b: [0.0, 0.2681, 0.2106], ra: 0.0087, rb: 0.007, sx: 1.2, k: 0.0023, color: "#d0656c", part: "jaw" },
    { bone: "chest", a: [0.038, 0.222, 0.085], ra: 0.036, sx: 0.7, k: 0.025, color: c.top, both: true },
    { bone: "fore0L", a: catFore[0], b: catFore[1], ra: 0.032, rb: 0.022, sx: 0.85, k: 0.022, color: c.top, both: true },
    { bone: "fore1L", a: catFore[1], b: catFore[2], ra: 0.0215, rb: 0.0148, k: 0.01, color: c.leg, both: true },
    { bone: "fore2L", a: catFore[2], b: catFore[3], ra: 0.015, rb: 0.0145, k: 0.008, color: c.sock, both: true },
    { bone: "hind0L", a: [0.04, 0.205, -0.112], b: [0.049, 0.15, -0.078], ra: 0.05, rb: 0.03, sx: 0.66, k: 0.025, color: c.top, both: true },
    { bone: "hind1L", a: catHind[1], b: catHind[2], ra: 0.026, rb: 0.0135, sx: 0.9, k: 0.016, color: c.leg, both: true },
    { bone: "hind2L", a: catHind[2], b: catHind[3], ra: 0.014, rb: 0.0135, k: 0.008, color: c.sock, both: true },
    ...(["fore", "hind"] as const).flatMap((k): Muscle[] => {
      const f = (k === "fore" ? catFore : catHind)[3];
      return [
        { bone: `${k}3L`, a: [f[0], 0.0155, f[2] + 0.004], b: [f[0], 0.013, f[2] + 0.016], ra: 0.0158, rb: 0.0145, k: 0.008, color: c.sock, both: true },
        ...[-0.0105, -0.0036, 0.0036, 0.0105].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.0105, f[2] + 0.026 - Math.abs(dx) * 0.5], ra: 0.0068, k: 0.0035, color: c.sock, both: true })),
      ];
    }),
    { bone: "tail0", a: [0, 0.245, -0.15], b: [0, 0.265, -0.215], ra: 0.0195, rb: 0.0165, k: 0.02, color: c.top },
    { bone: "tail1", a: [0, 0.265, -0.215], b: [0, 0.3, -0.262], ra: 0.0165, rb: 0.0155, k: 0.01, color: c.top },
    { bone: "tail2", a: [0, 0.3, -0.262], b: [0, 0.35, -0.288], ra: 0.0155, rb: 0.015, k: 0.01, color: c.top },
    { bone: "tail3", a: [0, 0.35, -0.288], b: [0, 0.403, -0.288], ra: 0.015, rb: 0.0145, k: 0.01, color: c.top },
    { bone: "tail4", a: [0, 0.403, -0.288], b: [0, 0.452, -0.272], ra: 0.0145, rb: 0.009, k: 0.01, color: c.tip },
  ],
  coats: {
    orange: {
      base: "#d98a3e", parts: { top: "#d98a3e", belly: "#f6e3c8", bib: "#f9ecd8", face: "#f6e6d0", cheek: "#e2a058", ear: "#cf8038", chin: "#f9efe0", leg: "#dc9248", sock: "#f6e6d0", tip: "#b8642a" },
      coat: (p, c) => mix(c, hexRgb("#a9551f"), tabby(p, 0.305)),
    },
    grey: {
      base: "#8e8a86", parts: { top: "#8e8a86", belly: "#cfc9c1", bib: "#d9d3ca", face: "#d9d3ca", cheek: "#a39e98", ear: "#7d7975", chin: "#e6e1d8", leg: "#938e89", sock: "#c9c3bb", tip: "#4a4644" },
      coat: (p, c) => mix(c, hexRgb("#45413f"), tabby(p, 0.305)),
    },
    black: { base: "#2d2a2c", parts: { top: "#2d2a2c", belly: "#363235", bib: "#363235", face: "#343033", cheek: "#322e31", ear: "#2a2729", chin: "#363235", leg: "#2d2a2c", sock: "#2d2a2c", tip: "#262426" } },
    white: { base: "#f1ece4", parts: { top: "#f1ece4", belly: "#fbf8f2", bib: "#fbf8f2", face: "#fbf8f2", cheek: "#f4efe7", ear: "#f1ece4", chin: "#fbf8f2", leg: "#f4efe7", sock: "#fbf8f2", tip: "#f1ece4" } },
  },
};

/** Stripes round the back, the legs and the tail, and lines on the forehead. */
function tabby(p: Vec3, headY: number): number {
  const wobble = noise(p[0] * 40, p[1] * 36, p[2] * 30) * 0.9;
  if (p[2] > 0.135 && p[1] > 0.252) return step(Math.sin(p[0] * 300 + wobble), 0.35, 0.75) * step(p[1], headY + 0.014, headY + 0.03) * step(p[2], 0.2, 0.185) * 0.85;
  const along = p[2] < -0.17 ? p[2] * 60 - p[1] * 110 : p[2] * 170;
  const onLeg = p[1] < 0.16 ? Math.sin(p[1] * 260 + wobble) : Math.sin(along + wobble * 1.4 + Math.abs(p[0]) * 40);
  return step(onLeg, 0.25, 0.62) * step(p[1], 0.06, 0.1) * (p[1] < 0.16 ? 0.6 : 0.85) * (p[2] < -0.17 ? 1 : step(p[1], 0.18, 0.21) + (p[1] < 0.16 ? 1 : 0));
}

export const SPECIES = { dog: DOG, cat: CAT } satisfies Record<string, Species>;
export type AnimalKind = keyof typeof SPECIES;
