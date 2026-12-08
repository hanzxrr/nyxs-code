// How the dog's and the cat's hair grows in the "real" look, coat by coat.
import type { Vec3 } from "../math";
import type { Eye } from "./body";
import { hexRgb, type Muscle } from "./mesh";
import type { FurSpec } from "./real";
import { mix, noise, step, type AnimalKind, type Coats } from "./species";

const both = (p: Vec3, r: number, soft?: number) => [{ at: p, r, soft }, { at: [-p[0], p[1], p[2]] as Vec3, r, soft }];

const DOG_FUR = (k: number, tail = 1, feather = 1): FurSpec => ({
  length: [
    ["tail0", 0.045 * k * tail], ["tail", 0.07 * k * tail],
    ["head", 0.012 * k], ["jaw", 0.008 * k], ["ear", 0.028 * k * feather],
    ["neck", 0.05 * k], ["chest", 0.042 * k], ["pelvis", 0.036 * k],
    ["fore0", 0.032 * k], ["fore1", 0.022 * k * feather], ["fore2", 0.007 * k], ["fore3", 0.005 * k],
    ["hind0", 0.04 * k], ["hind1", 0.028 * k * feather], ["hind2", 0.007 * k], ["hind3", 0.005 * k],
    ["", 0.03 * k],
  ],
  density: 700,
  // A dog's coat lies down along the body: the tips stand off it little and reach back.
  comb: 1.0,
  stand: 0.42,
  shells: 26,
  root: 0.55,
  clump: 30,
  roughness: 0.78,
  sheen: 0.18,
  bare: [...both([0.0445, 0.7425, 0.4045], 0.017, 0.01), { at: [0, 0.705, 0.517], r: 0.03, soft: 0.012 }],
  short: [{ at: [0, 0.69, 0.47], r: 0.07, k: 0.15 }, { at: [0, 0.73, 0.39], r: 0.07, k: 0.4 }],
});

const CAT_FUR = (k: number): FurSpec => ({
  length: [["tail", 0.016 * k], ["head", 0.006 * k], ["jaw", 0.005 * k], ["ear", 0.004 * k], ["neck", 0.016 * k], ["chest", 0.014 * k], ["pelvis", 0.013 * k], ["fore2", 0.004 * k], ["fore3", 0.003 * k], ["hind2", 0.004 * k], ["hind3", 0.003 * k], ["", 0.009 * k]],
  density: 1500,
  comb: 1.0,
  stand: 0.5,
  shells: 22,
  root: 0.5,
  clump: 70,
  roughness: 0.72,
  sheen: 0.2,
  bare: [...both([0.0255, 0.304, 0.193], 0.014, 0.006), { at: [0, 0.288, 0.2185], r: 0.009, soft: 0.005 }],
  short: [{ at: [0, 0.283, 0.205], r: 0.032, k: 0.3 }],
});

/** Hair of each coat: a golden is long and feathered, a black dog is short. */
export const REAL_FUR: Record<AnimalKind, Record<string, FurSpec>> = {
  dog: { golden: DOG_FUR(1, 1.15, 1.4), shepherd: DOG_FUR(0.72, 1.2, 0.9), white: DOG_FUR(1.05, 1.1, 1.2), black: DOG_FUR(0.36, 0.5, 0.6) },
  cat: { orange: CAT_FUR(1), grey: CAT_FUR(1), black: CAT_FUR(0.9), white: CAT_FUR(1.35) },
};

const dogFore: [Vec3, Vec3, Vec3, Vec3] = [[0.085, 0.455, 0.2], [0.092, 0.33, 0.125], [0.09, 0.115, 0.155], [0.09, 0.03, 0.172]];
const dogHind: [Vec3, Vec3, Vec3, Vec3] = [[0.08, 0.47, -0.235], [0.092, 0.305, -0.155], [0.088, 0.155, -0.305], [0.088, 0.03, -0.268]];

/** A dog as built in nature: a deep chest, a smaller skull on a longer muzzle, small eyes, strong legs and tight paws. Same bones as the drawn one. */
const DOG_MUSCLES = (c: Record<string, string>): Muscle[] => [
  { bone: "chest", a: [0, 0.465, 0.12], b: [0, 0.49, -0.07], ra: 0.128, rb: 0.115, sx: 0.76, k: 0.06, color: c.top },
  { bone: "chest", a: [0, 0.405, 0.16], b: [0, 0.39, -0.02], ra: 0.08, rb: 0.072, sx: 0.85, k: 0.07, color: c.belly },
  { bone: "pelvis", a: [0, 0.5, -0.06], b: [0, 0.51, -0.2], ra: 0.1, rb: 0.102, sx: 0.8, k: 0.07, color: c.top },
  { bone: "pelvis", a: [0, 0.43, -0.02], b: [0, 0.45, -0.15], ra: 0.062, rb: 0.06, sx: 0.8, k: 0.06, color: c.belly },
  { bone: "pelvis", a: [0, 0.495, -0.255], ra: 0.1, sx: 0.86, k: 0.06, color: c.top },
  { bone: "chest", a: [0, 0.45, 0.215], ra: 0.088, sx: 0.84, k: 0.06, color: c.bib },
  { bone: "neck", a: [0, 0.535, 0.17], b: [0, 0.635, 0.285], ra: 0.112, rb: 0.088, sx: 0.84, k: 0.07, color: c.top },
  { bone: "neck", a: [0, 0.49, 0.225], b: [0, 0.6, 0.32], ra: 0.072, rb: 0.058, k: 0.06, color: c.bib },
  { bone: "head", a: [0.0, 0.72, 0.33], ra: 0.085, sx: 0.94, sy: 0.88, k: 0.045, color: c.top },
  { bone: "head", a: [0.036, 0.69, 0.37], ra: 0.05, k: 0.04, color: c.face, both: true },
  { bone: "head", a: [0.0, 0.7, 0.4], b: [0.0, 0.69, 0.492], ra: 0.054, rb: 0.046, sx: 0.88, sy: 1.0, k: 0.03, color: c.face },
  { bone: "head", a: [0.02, 0.665, 0.475], b: [0.026, 0.664, 0.41], ra: 0.031, rb: 0.034, k: 0.02, color: c.face, both: true },
  { bone: "head", a: [0.03, 0.765, 0.38], ra: 0.023, k: 0.03, color: c.brow, both: true },
  { bone: "head", a: [0.0, 0.705, 0.517], ra: 0.021, sx: 1.35, sy: 0.82, k: 0.008, color: "#211c1c", part: "nose" },
  { bone: "head", a: [0.009, 0.701, 0.536], ra: 0.0042, sx: 1.4, k: 0.003, color: "#0c0a0a", part: "nose", both: true, cut: true },
  { bone: "head", a: [0.0445, 0.7425, 0.4085], ra: 0.0165, k: 0.004, color: "#1d1514", both: true, cut: true },
  { bone: "earL", a: [0.07, 0.774, 0.31], b: [0.108, 0.718, 0.328], ra: 0.026, rb: 0.038, sx: 0.48, k: 0.022, color: c.ear, both: true },
  { bone: "earL", a: [0.108, 0.718, 0.328], b: [0.111, 0.645, 0.35], ra: 0.038, rb: 0.022, sx: 0.44, k: 0.02, color: c.ear, both: true },
  { bone: "jaw", a: [0.0, 0.645, 0.39], b: [0.0, 0.642, 0.47], ra: 0.034, rb: 0.026, sx: 0.92, k: 0.02, color: c.chin, part: "jaw" },
  { bone: "jaw", a: [0.0, 0.661, 0.405], b: [0.0, 0.657, 0.462], ra: 0.016, rb: 0.015, sx: 1.2, k: 0.004, color: "#b8565e", part: "jaw" },
  { bone: "chest", a: [0.072, 0.5, 0.16], ra: 0.074, sx: 0.68, k: 0.05, color: c.top, both: true },
  { bone: "fore0L", a: dogFore[0], b: dogFore[1], ra: 0.07, rb: 0.048, sx: 0.78, k: 0.045, color: c.top, both: true },
  { bone: "fore1L", a: dogFore[1], b: dogFore[2], ra: 0.044, rb: 0.031, sx: 0.92, k: 0.022, color: c.leg, both: true },
  { bone: "fore2L", a: dogFore[2], b: dogFore[3], ra: 0.03, rb: 0.03, k: 0.015, color: c.sock, both: true },
  { bone: "hind0L", a: [0.072, 0.45, -0.225], b: [0.088, 0.32, -0.168], ra: 0.1, rb: 0.062, sx: 0.6, k: 0.05, color: c.top, both: true },
  { bone: "hind0L", a: [0.07, 0.43, -0.29], b: [0.086, 0.31, -0.2], ra: 0.07, rb: 0.045, sx: 0.6, k: 0.05, color: c.top, both: true },
  { bone: "hind1L", a: dogHind[1], b: dogHind[2], ra: 0.055, rb: 0.03, sx: 0.85, k: 0.03, color: c.leg, both: true },
  { bone: "hind2L", a: dogHind[2], b: dogHind[3], ra: 0.029, rb: 0.029, k: 0.015, color: c.sock, both: true },
  ...(["fore", "hind"] as const).flatMap((k): Muscle[] => {
    const f = (k === "fore" ? dogFore : dogHind)[3];
    return [
      { bone: `${k}3L`, a: [f[0], 0.026, f[2] + 0.008], b: [f[0], 0.022, f[2] + 0.03], ra: 0.03, rb: 0.027, sx: 0.95, k: 0.014, color: c.sock, both: true },
      ...[-0.017, -0.006, 0.006, 0.017].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.017, f[2] + 0.045 - Math.abs(dx) * 0.5], ra: 0.0115, sy: 0.85, k: 0.006, color: c.sock, both: true })),
      ...[-0.017, -0.006, 0.006, 0.017].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.011, f[2] + 0.055 - Math.abs(dx) * 0.5], b: [f[0] + dx, 0.005, f[2] + 0.062 - Math.abs(dx) * 0.5], ra: 0.0035, rb: 0.0018, k: 0.002, color: "#2a2224", part: "nose", both: true })),
    ];
  }),
  { bone: "tail0", a: [0, 0.55, -0.3], b: [0, 0.59, -0.41], ra: 0.04, rb: 0.033, k: 0.04, color: c.top },
  { bone: "tail1", a: [0, 0.59, -0.41], b: [0, 0.64, -0.49], ra: 0.033, rb: 0.028, k: 0.02, color: c.top },
  { bone: "tail2", a: [0, 0.64, -0.49], b: [0, 0.71, -0.54], ra: 0.028, rb: 0.021, k: 0.02, color: c.top },
  { bone: "tail3", a: [0, 0.71, -0.54], b: [0, 0.78, -0.555], ra: 0.021, rb: 0.01, k: 0.02, color: c.tip },
];

/** A dog's lips are dark skin: a line along the mouth. */
const lips = (p: Vec3, c: [number, number, number]): [number, number, number] =>
  mix(c, hexRgb("#2a201d"), p[2] > 0.405 && Math.abs(p[0]) < 0.06 ? step(p[1], 0.652, 0.646) * step(p[1], 0.628, 0.636) : 0);

/** Coats as they are seen, less saturated than the drawn ones. */
const DOG_COATS: Coats = {
  golden: { base: "#a9824f", parts: { top: "#a9824f", belly: "#c9a97a", bib: "#c4a171", face: "#b08856", brow: "#a9824f", ear: "#93683c", chin: "#b08856", leg: "#b38c5a", sock: "#c4a173", tip: "#c9a97a" }, coat: (p, c) => lips(p, c) },
  shepherd: {
    base: "#9a6a3e", parts: { top: "#9a6a3e", belly: "#b98f5f", bib: "#ad8050", face: "#2a211f", brow: "#9a6a3e", ear: "#2c2220", chin: "#2a211f", leg: "#a37346", sock: "#b48656", tip: "#1d1818" },
    coat: (p, c) => mix(lips(p, c), hexRgb("#1e1919"), step(p[1] + noise(p[0] * 30, p[1] * 30, p[2] * 24) * 0.018, 0.5, 0.56) * step(p[2], 0.24, 0.12) * step(Math.abs(p[0]), 0.16, 0.1)),
  },
  white: { base: "#e6ded1", parts: { top: "#e6ded1", belly: "#ede7dd", bib: "#ede7dd", face: "#eae3d8", brow: "#e6ded1", ear: "#b8915f", chin: "#eae3d8", leg: "#e9e2d6", sock: "#ede7dd", tip: "#ede7dd" }, coat: (p, c) => mix(lips(p, c), hexRgb("#a87442"), step(noise(p[0] * 9 + 2, p[1] * 8, p[2] * 7 + 1), 0.12, 0.2) * step(p[1], 0.36, 0.44)) },
  black: { base: "#1f1c1c", parts: { top: "#1f1c1c", belly: "#252121", bib: "#d9d1c6", face: "#221f1f", brow: "#7a4f2e", ear: "#1b1919", chin: "#7a4f2e", leg: "#1f1c1c", sock: "#8a5d36", tip: "#1b1919" }, coat: (p, c) => lips(p, c) },
};

const catFore: [Vec3, Vec3, Vec3, Vec3] = [[0.045, 0.205, 0.1], [0.049, 0.145, 0.06], [0.047, 0.052, 0.078], [0.047, 0.015, 0.086]];
const catHind: [Vec3, Vec3, Vec3, Vec3] = [[0.044, 0.215, -0.115], [0.052, 0.135, -0.07], [0.048, 0.066, -0.148], [0.048, 0.015, -0.128]];

/** A cat with a small head, almond eyes, a long body and a thick tail. */
const CAT_MUSCLES = (c: Record<string, string>): Muscle[] => [
  { bone: "chest", a: [0, 0.215, 0.07], b: [0, 0.23, -0.025], ra: 0.058, rb: 0.055, sx: 0.78, k: 0.03, color: c.top },
  { bone: "chest", a: [0, 0.192, 0.055], b: [0, 0.19, -0.045], ra: 0.04, rb: 0.042, sx: 0.85, k: 0.035, color: c.belly },
  { bone: "pelvis", a: [0, 0.225, -0.025], b: [0, 0.232, -0.1], ra: 0.054, rb: 0.055, sx: 0.84, k: 0.03, color: c.top },
  { bone: "pelvis", a: [0, 0.2, -0.04], b: [0, 0.205, -0.1], ra: 0.038, rb: 0.038, sx: 0.85, k: 0.03, color: c.belly },
  { bone: "pelvis", a: [0, 0.222, -0.123], ra: 0.052, sx: 0.88, k: 0.03, color: c.top },
  { bone: "chest", a: [0, 0.207, 0.1], ra: 0.04, sx: 0.85, k: 0.03, color: c.bib },
  { bone: "neck", a: [0, 0.238, 0.09], b: [0, 0.272, 0.135], ra: 0.048, rb: 0.04, sx: 0.9, k: 0.035, color: c.top },
  { bone: "neck", a: [0, 0.222, 0.115], b: [0, 0.255, 0.155], ra: 0.033, rb: 0.029, k: 0.03, color: c.bib },
  { bone: "head", a: [0.0, 0.302, 0.155], ra: 0.046, sx: 1.04, sy: 0.9, k: 0.02, color: c.top },
  { bone: "head", a: [0.026, 0.284, 0.17], ra: 0.029, k: 0.022, color: c.cheek, both: true },
  { bone: "head", a: [0.0, 0.287, 0.186], b: [0.0, 0.279, 0.203], ra: 0.022, rb: 0.017, k: 0.016, color: c.face },
  { bone: "head", a: [0.0105, 0.274, 0.205], ra: 0.0135, k: 0.007, color: c.face, both: true },
  { bone: "head", a: [0.0, 0.306, 0.193], b: [0.0, 0.289, 0.213], ra: 0.013, rb: 0.009, k: 0.014, color: c.top },
  { bone: "head", a: [0.0, 0.288, 0.2185], ra: 0.0065, sx: 1.25, sy: 0.8, k: 0.003, color: "#b9737b", part: "nose" },
  { bone: "head", a: [0.0255, 0.304, 0.197], ra: 0.0125, sx: 1.05, sy: 0.85, k: 0.003, color: "#262022", both: true, cut: true },
  { bone: "earL", a: [0.034, 0.341, 0.153], b: [0.045, 0.381, 0.151], ra: 0.02, rb: 0.0035, sx: 0.88, k: 0.012, color: c.ear, both: true },
  { bone: "earL", a: [0.036, 0.346, 0.169], b: [0.045, 0.374, 0.163], ra: 0.0115, rb: 0.003, k: 0.005, color: "#cf9a92", both: true, cut: true },
  { bone: "jaw", a: [0.0, 0.2646, 0.178], b: [0.0, 0.261, 0.2], ra: 0.017, rb: 0.012, k: 0.008, color: c.chin, part: "jaw" },
  { bone: "jaw", a: [0.0, 0.2704, 0.186], b: [0.0, 0.2685, 0.2], ra: 0.0075, rb: 0.006, sx: 1.2, k: 0.002, color: "#c45a62", part: "jaw" },
  { bone: "chest", a: [0.036, 0.22, 0.085], ra: 0.035, sx: 0.7, k: 0.025, color: c.top, both: true },
  { bone: "fore0L", a: catFore[0], b: catFore[1], ra: 0.031, rb: 0.022, sx: 0.85, k: 0.022, color: c.top, both: true },
  { bone: "fore1L", a: catFore[1], b: catFore[2], ra: 0.021, rb: 0.015, k: 0.01, color: c.leg, both: true },
  { bone: "fore2L", a: catFore[2], b: catFore[3], ra: 0.015, rb: 0.0145, k: 0.008, color: c.sock, both: true },
  { bone: "hind0L", a: [0.04, 0.205, -0.112], b: [0.049, 0.15, -0.078], ra: 0.05, rb: 0.03, sx: 0.66, k: 0.025, color: c.top, both: true },
  { bone: "hind1L", a: catHind[1], b: catHind[2], ra: 0.026, rb: 0.0135, sx: 0.9, k: 0.016, color: c.leg, both: true },
  { bone: "hind2L", a: catHind[2], b: catHind[3], ra: 0.014, rb: 0.0135, k: 0.008, color: c.sock, both: true },
  ...(["fore", "hind"] as const).flatMap((k): Muscle[] => {
    const f = (k === "fore" ? catFore : catHind)[3];
    return [
      { bone: `${k}3L`, a: [f[0], 0.014, f[2] + 0.004], b: [f[0], 0.012, f[2] + 0.015], ra: 0.015, rb: 0.0138, k: 0.007, color: c.sock, both: true },
      ...[-0.0095, -0.0033, 0.0033, 0.0095].map((dx): Muscle => ({ bone: `${k}3L`, a: [f[0] + dx, 0.0095, f[2] + 0.023 - Math.abs(dx) * 0.5], ra: 0.006, k: 0.003, color: c.sock, both: true })),
    ];
  }),
  { bone: "tail0", a: [0, 0.245, -0.15], b: [0, 0.265, -0.215], ra: 0.019, rb: 0.017, k: 0.02, color: c.top },
  { bone: "tail1", a: [0, 0.265, -0.215], b: [0, 0.3, -0.262], ra: 0.017, rb: 0.016, k: 0.01, color: c.top },
  { bone: "tail2", a: [0, 0.3, -0.262], b: [0, 0.35, -0.288], ra: 0.016, rb: 0.0155, k: 0.01, color: c.top },
  { bone: "tail3", a: [0, 0.35, -0.288], b: [0, 0.403, -0.288], ra: 0.0155, rb: 0.015, k: 0.01, color: c.top },
  { bone: "tail4", a: [0, 0.403, -0.288], b: [0, 0.452, -0.272], ra: 0.015, rb: 0.01, k: 0.01, color: c.tip },
];

/** What a real animal is made of: its muscles, its coats and its eyes, over the drawn one's bones. */
export const REAL_BODY: Record<AnimalKind, { muscles: (c: Record<string, string>) => Muscle[]; coats?: Coats; eye: Partial<Eye> }> = {
  dog: { muscles: DOG_MUSCLES, coats: DOG_COATS, eye: { at: [0.0445, 0.7425, 0.4045], r: 0.0138, out: [0.38, 0.08, 0.92], iris: "#33200f", white: "#170e09" } },
  cat: { muscles: CAT_MUSCLES, eye: { at: [0.0255, 0.304, 0.193], r: 0.0128, out: [0.36, 0.05, 0.93], iris: "#b9a032", white: "#a89338" } },
};

/** How much longer a real animal's steps are than the drawn one's: fewer, longer, unhurried steps. */
export const REAL_STRIDE: Record<AnimalKind, number> = { dog: 1.25, cat: 1.2 };

/** What each animal's eyes look like for real: most of a dog's eye is iris. */
export const REAL_EYES: Record<AnimalKind, { white: string; size: number; rim: string }> = {
  dog: { white: "#3a2216", size: 1, rim: "#1d1514" },
  cat: { white: "#b9a24a", size: 1, rim: "#262022" },
};
