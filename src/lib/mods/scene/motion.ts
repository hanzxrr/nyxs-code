/**
 * The CSS animations of a theme's Svg, worked out by hand: given the seconds gone by, where each
 * one is. Only what the scenes use is read (transforms in px and degrees, opacity); anything else
 * throws `Unsupported`, and the scene is then shown as the browser draws it.
 */

export class Unsupported extends Error {}

/** a b c d e f, as canvas and SVG write them. */
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** How much a matrix enlarges what it draws, in its longest direction. */
export const stretch = (m: Matrix) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));

/** One function of a transform, in its longest form, so `translateX(2px)` and `translate(2px, 3px)` mix. */
export interface Op {
  fn: "translate" | "rotate" | "scale" | "skewX" | "skewY" | "matrix";
  v: number[];
}

const DEGREES: Record<string, number> = { "": 1, deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };

function amount(text: string, kind: "length" | "angle" | "number"): number {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  if (!m) throw new Unsupported(`"${text}" in a transform`);
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (kind === "angle" && unit in DEGREES) return n * DEGREES[unit];
  if (kind === "length" ? unit === "" || unit === "px" : unit === "") return n;
  throw new Unsupported(`"${text}" in a transform`);
}

/** A `transform`, as CSS or as the SVG attribute writes it. "none" is no function at all. */
export function parseTransform(text: string): Op[] {
  const ops: Op[] = [];
  const rest = text.trim().replace(/([a-z0-9]+)\(([^()]*)\)[\s,]*/gi, (_, fn: string, inside: string) => {
    const args = inside.trim().split(/[\s,]+/).filter(Boolean);
    const at = (i: number, kind: "length" | "angle" | "number", otherwise: number) => (args[i] === undefined ? otherwise : amount(args[i], kind));
    switch (fn.toLowerCase()) {
      case "translate": ops.push({ fn: "translate", v: [at(0, "length", 0), at(1, "length", 0)] }); break;
      case "translate3d": ops.push({ fn: "translate", v: [at(0, "length", 0), at(1, "length", 0)] }); break;
      case "translatex": ops.push({ fn: "translate", v: [at(0, "length", 0), 0] }); break;
      case "translatey": ops.push({ fn: "translate", v: [0, at(0, "length", 0)] }); break;
      case "rotate":
      case "rotatez": {
        const [x, y] = [at(1, "length", 0), at(2, "length", 0)];
        if (x || y) ops.push({ fn: "translate", v: [x, y] });
        ops.push({ fn: "rotate", v: [at(0, "angle", 0)] });
        if (x || y) ops.push({ fn: "translate", v: [-x, -y] });
        break;
      }
      case "scale": ops.push({ fn: "scale", v: [at(0, "number", 1), at(1, "number", at(0, "number", 1))] }); break;
      case "scalex": ops.push({ fn: "scale", v: [at(0, "number", 1), 1] }); break;
      case "scaley": ops.push({ fn: "scale", v: [1, at(0, "number", 1)] }); break;
      case "skewx": ops.push({ fn: "skewX", v: [at(0, "angle", 0)] }); break;
      case "skewy": ops.push({ fn: "skewY", v: [at(0, "angle", 0)] }); break;
      case "matrix": {
        if (args.length !== 6) throw new Unsupported(`"${text}"`);
        ops.push({ fn: "matrix", v: args.map((a) => amount(a, "number")) });
        break;
      }
      default: throw new Unsupported(`${fn}() in a transform`);
    }
    return "";
  });
  if (rest && rest !== "none") throw new Unsupported(`"${rest}" in a transform`);
  return ops;
}

export function opsMatrix(ops: Op[]): Matrix {
  let m = IDENTITY;
  for (const { fn, v } of ops) {
    if (fn === "translate") m = multiply(m, [1, 0, 0, 1, v[0], v[1]]);
    else if (fn === "scale") m = multiply(m, [v[0], 0, 0, v[1], 0, 0]);
    else if (fn === "matrix") m = multiply(m, v as Matrix);
    else {
      const a = (v[0] * Math.PI) / 180;
      if (fn === "rotate") m = multiply(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
      else m = multiply(m, fn === "skewX" ? [1, 0, Math.tan(a), 1, 0, 0] : [1, Math.tan(a), 0, 1, 0, 0]);
    }
  }
  return m;
}

const still = (op: Op): Op => ({ fn: op.fn, v: op.v.map(() => (op.fn === "scale" ? 1 : 0)) });

/** Both lists with the same functions, "none" standing for each of them at rest. CSS turns lists
 *  that don't match into matrices and mixes those, which no scene needs. */
export function matched(a: Op[], b: Op[]): [Op[], Op[]] {
  if (!a.length) a = b.map(still);
  else if (!b.length) b = a.map(still);
  if (a.length !== b.length || a.some((op, i) => op.fn !== b[i].fn || op.fn === "matrix")) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Unsupported("a transform that changes its functions on the way");
  }
  return [a, b];
}

export type Easing = (p: number) => number;

function bezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const at = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (p) => {
    if (p <= 0 || p >= 1) return p <= 0 ? 0 : 1;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 22; i++) {
      const mid = (low + high) / 2;
      if (at(mid, x1, x2) < p) low = mid;
      else high = mid;
    }
    return at((low + high) / 2, y1, y2);
  };
}

export function parseEasing(text: string): Easing {
  const t = text.trim().toLowerCase();
  if (t === "linear") return (p) => p;
  if (t === "ease" || t === "") return bezier(0.25, 0.1, 0.25, 1);
  if (t === "ease-in") return bezier(0.42, 0, 1, 1);
  if (t === "ease-out") return bezier(0, 0, 0.58, 1);
  if (t === "ease-in-out") return bezier(0.42, 0, 0.58, 1);
  if (t === "step-start") return parseEasing("steps(1, start)");
  if (t === "step-end") return parseEasing("steps(1, end)");
  const cubic = /^cubic-bezier\(([^)]+)\)$/.exec(t);
  const points = cubic?.[1].split(",").map(Number);
  if (points?.length === 4 && points.every(Number.isFinite)) return bezier(points[0], points[1], points[2], points[3]);
  const stepped = /^steps\(\s*(\d+)\s*(?:,\s*(start|end|jump-start|jump-end)\s*)?\)$/.exec(t);
  if (stepped && Number(stepped[1]) > 0) {
    const n = Number(stepped[1]);
    const early = stepped[2]?.endsWith("start") ? 1 : 0;
    // A hair over, so a step due exactly now isn't missed by the last decimal.
    return (p) => Math.min(1, (Math.floor(p * n + 1e-9) + (p < 1 ? early : 0)) / n);
  }
  throw new Unsupported(`the timing "${text}"`);
}

/** A value at a moment of the way (0 to 1) and how it goes on from there to the next one. */
export interface Key<T> {
  at: number;
  value: T;
  easing: Easing;
}

export interface Timing {
  duration: number;
  delay: number;
  /** Infinity for one that never ends. */
  iterations: number;
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
  fill: "none" | "forwards" | "backwards" | "both";
}

/** How far along its keyframes an animation is `t` seconds in, or null while it changes nothing. */
export function progressAt(a: Timing, t: number): number | null {
  const active = a.duration * a.iterations;
  let local = t - a.delay;
  if (local < 0) {
    if (a.fill !== "backwards" && a.fill !== "both") return null;
    local = 0;
  }
  const ended = local >= active;
  if (ended && a.fill !== "forwards" && a.fill !== "both") return null;
  const whole = ended ? a.iterations : local / a.duration;
  // At the very end it stays at the end of its last turn, not at the start of one more.
  const turn = ended && Number.isInteger(whole) ? whole - 1 : Math.floor(whole);
  const p = whole - turn;
  const back = a.direction === "reverse" || (a.direction === "alternate" && turn % 2 === 1) || (a.direction === "alternate-reverse" && turn % 2 === 0);
  return back ? 1 - p : p;
}

/** The two keys `p` falls between and how far it is from the first to the second. */
function between<T>(keys: Key<T>[], p: number): [T, T, number] {
  let i = 0;
  while (i < keys.length - 2 && p >= keys[i + 1].at) i++;
  const [a, b] = [keys[i], keys[i + 1]];
  const span = b.at - a.at;
  return [a.value, b.value, a.easing(span > 0 ? Math.min(1, Math.max(0, (p - a.at) / span)) : 1)];
}

export function numberAt(keys: Key<number>[], p: number): number {
  const [a, b, k] = between(keys, p);
  return a + (b - a) * k;
}

/** Keys gone through `alignKeys`, so each pair has the same functions. */
export function opsAt(keys: Key<[Op[], Op[]]>[], p: number): Op[] {
  const [a, b, k] = between(keys, p);
  // Each key holds its functions as they go with the key before and with the one after.
  const [from, to] = [a[1], b[0]];
  return from.map((op, i) => ({ fn: op.fn, v: op.v.map((v, j) => v + (to[i].v[j] - v) * k) }));
}

export function alignKeys(keys: Key<Op[]>[]): Key<[Op[], Op[]]>[] {
  const out = keys.map((k): Key<[Op[], Op[]]> => ({ ...k, value: [k.value, k.value] }));
  for (let i = 0; i + 1 < keys.length; i++) {
    const [a, b] = matched(keys[i].value, keys[i + 1].value);
    out[i].value[1] = a;
    out[i + 1].value[0] = b;
  }
  return out;
}
