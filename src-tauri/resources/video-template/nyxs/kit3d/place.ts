// A place as the direction layer knows it: where people can stand, what there is to look at, what is in
// the way and how far the camera can go; and the geometry `direct()` does with it. Pure: no React, no three.
import type { CameraState } from "./camera";
import { clamp, lerp, rad, type Vec3 } from "./math";

export const UP: Vec3 = [0, 1, 0];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
export const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
export const step = (v: number, q: number) => Math.round(v / q) * q;

/**
 * Where someone can stand. `seat`: whoever is here sits, on a seat this high in metres (`true` is a kitchen
 * chair, `SEAT`); put it at the middle of the seat, inside the chair's solid. `out`: out of sight (behind a
 * door), so coming in from it isn't a pop.
 */
export type Mark = {
  pos: Vec3;
  note?: string;
  seat?: boolean | number;
  /**
   * Of a seat: degrees its chair faces (0 = +z, as `<Chair turn>`). Whoever sits there faces the same way, whatever they
   * look at. Without it, `stage()` takes it from the solid round the seat (the mark sits towards the chair's front).
   */
  face?: number;
  out?: boolean;
};
/** Metres from the floor to the top of a kitchen chair's seat: a mark's `seat: true`. */
export const SEAT = 0.45;
/**
 * A chair as its stage knows it, to go with the kit's `<Chair>` drawn at the same `pos` and `turn` (degrees; at 0
 * it faces +z): the seat mark a hand towards its front, so whoever sits walks in from there, and its solid, so
 * nobody walks through it. `stage({ marks: { red: c.mark }, solids: { "red-chair": c.solid } })`.
 */
export function chair(pos: readonly [number, number], turn = 0, seat = SEAT): { mark: Mark; solid: Solid } {
  const a = rad(turn);
  const half = 0.25;
  return {
    mark: { pos: [pos[0] + Math.sin(a) * 0.08, 0, pos[1] + Math.cos(a) * 0.08], seat, face: turn },
    solid: { min: [pos[0] - half, 0, pos[1] - half], max: [pos[0] + half, seat + 0.5, pos[1] + half] },
  };
}

/** How high the seat of a mark is, or undefined when it isn't one. */
export const seatHeight = (m: Mark | undefined): number | undefined => (!m?.seat ? undefined : m.seat === true ? SEAT : m.seat);
/** Something to look at or to frame: its centre and its size as seen, in metres. */
export type Thing = { pos: Vec3; size: readonly [number, number]; note?: string };
/** A box nobody walks through and no camera enters: a counter, a bed, a pillar. */
export type Solid = { min: Vec3; max: Vec3 };
/**
 * The box the camera may stand in: inside the walls and over the floor that was built, or it looks
 * through a wall or past the edge of the floor into nothing. `null` at an end leaves that side open.
 */
export type Walls = { x?: readonly [number | null, number | null]; z?: readonly [number | null, number | null]; top?: number };
export type Stage = { marks: Record<string, Mark>; things: Record<string, Thing>; solids: Record<string, Solid>; room?: Walls };

type MarkInput = readonly [number, number] | Vec3 | (Omit<Mark, "pos"> & { pos: readonly [number, number] | Vec3 });
type ThingInput = Vec3 | { pos: Vec3; size?: readonly [number, number] | number; note?: string };
type SolidInput = Solid | readonly [Vec3, Vec3];

const onFloor = (p: readonly number[]): Vec3 => (p.length === 2 ? [p[0], 0, p[1]] : [p[0], p[1], p[2]]);
export const inBox = (p: Vec3, s: Solid, pad = 0) => p[0] > s.min[0] - pad && p[0] < s.max[0] + pad && p[2] > s.min[2] - pad && p[2] < s.max[2] + pad;
/** A box that stops someone walking: it starts under the knee and isn't a carpet. */
export const blocks = (s: Solid) => s.min[1] < 0.5 && s.max[1] > 0.12;

/**
 * A place's marks, things and solids, in the place's own file so every scene shot there uses the same
 * names. Marks are `[x, z]` on the floor; things are their centre and `[width, height]`; solids are
 * `[min, max]`.
 */
export function stage(input: { marks?: Record<string, MarkInput>; things?: Record<string, ThingInput>; solids?: Record<string, SolidInput>; room?: Walls }): Stage {
  const solids: Record<string, Solid> = {};
  for (const [name, s] of Object.entries(input.solids ?? {})) {
    const [a, b] = "min" in s ? [s.min, s.max] : s;
    solids[name] = { min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] };
  }
  const marks: Record<string, Mark> = {};
  for (const [name, m] of Object.entries(input.marks ?? {})) {
    const mark: Mark = "pos" in m ? { ...m, pos: onFloor(m.pos) } : { pos: onFloor(m) };
    const inside = Object.entries(solids).find(([, s]) => blocks(s) && !mark.seat && inBox(mark.pos, s));
    if (inside) throw new Error(`The mark "${name}" is inside the solid "${inside[0]}": nobody can stand there. Move it out, or mark it as a seat.`);
    if (mark.seat && mark.face === undefined) {
      // A seat put a little towards its chair's front, as `chair()` does, faces that way.
      const round = Object.values(solids).find((s) => blocks(s) && inBox(mark.pos, s));
      if (round) {
        const dx = mark.pos[0] - (round.min[0] + round.max[0]) / 2;
        const dz = mark.pos[2] - (round.min[2] + round.max[2]) / 2;
        if (Math.hypot(dx, dz) > 0.03) mark.face = (Math.atan2(dx, dz) * 180) / Math.PI;
      }
    }
    marks[name] = mark;
  }
  const things: Record<string, Thing> = {};
  for (const [name, t] of Object.entries(input.things ?? {})) {
    const thing = "pos" in t ? t : { pos: t };
    const size = thing.size ?? 0.5;
    things[name] = { pos: thing.pos, size: typeof size === "number" ? [size, size] : size, note: "note" in thing ? thing.note : undefined };
  }
  const twice = Object.keys(marks).find((n) => n in things);
  if (twice) throw new Error(`"${twice}" is both a mark and a thing: give them different names.`);
  return { marks, things, solids, room: input.room };
}

/** The same stage somewhere else, for a place put down with `position`. */
export function moved(s: Stage, by: Vec3): Stage {
  const span = (r: Walls["x"], d: number) => (r ? ([r[0] === null ? null : r[0] + d, r[1] === null ? null : r[1] + d] as const) : undefined);
  return {
    marks: Object.fromEntries(Object.entries(s.marks).map(([n, m]) => [n, { ...m, pos: add(m.pos, by) }])),
    things: Object.fromEntries(Object.entries(s.things).map(([n, t]) => [n, { ...t, pos: add(t.pos, by) }])),
    solids: Object.fromEntries(Object.entries(s.solids).map(([n, b]) => [n, { min: add(b.min, by), max: add(b.max, by) }])),
    room: s.room ? { x: span(s.room.x, by[0]), z: span(s.room.z, by[2]), top: s.room.top === undefined ? undefined : s.room.top + by[1] } : undefined,
  };
}

/** Two places seen in one scene (a lift and the room behind its doors). The first one's walls stay. */
export function joined(...stages: Stage[]): Stage {
  const out: Stage = { marks: {}, things: {}, solids: {}, room: stages[0]?.room };
  for (const s of stages) {
    for (const kind of ["marks", "things", "solids"] as const) {
      for (const [n, v] of Object.entries(s[kind])) {
        if (n in out.marks || n in out.things || n in out.solids) throw new Error(`Two joined stages both have "${n}": rename one.`);
        (out[kind] as Record<string, unknown>)[n] = v;
      }
    }
  }
  return out;
}

export type Lens = Pick<CameraState, "pos" | "look" | "fov" | "roll">;
/** Shares of the picture kept clear at each edge: captions and the app's buttons in a vertical short. */
export type Safe = { top: number; bottom: number; left: number; right: number };
export const SAFE_TALL: Safe = { top: 0.12, bottom: 0.28, left: 0.04, right: 0.15 };
export const SAFE_WIDE: Safe = { top: 0.06, bottom: 0.16, left: 0.05, right: 0.05 };

export function axes(c: Lens) {
  const f = unit(sub(c.look, c.pos));
  const level = cross(f, UP);
  // Straight down there is no "right": take the world's.
  const r0 = len(level) < 1e-6 ? ([1, 0, 0] as Vec3) : unit(level);
  const u0 = cross(r0, f);
  const a = rad(c.roll);
  return { f, r: add(mul(r0, Math.cos(a)), mul(u0, Math.sin(a))), u: add(mul(r0, -Math.sin(a)), mul(u0, Math.cos(a))) };
}

/** Where a point of the world is in the picture: x and y as shares from the top left, z metres ahead of the lens. */
export function project(c: Lens, aspect: number, p: Vec3): { x: number; y: number; z: number } {
  const { f, r, u } = axes(c);
  const d = sub(p, c.pos);
  const z = dot(d, f);
  const t = Math.tan(rad(c.fov) / 2) * Math.max(z, 1e-6);
  return { x: 0.5 + dot(d, r) / (2 * t * aspect), y: 0.5 - dot(d, u) / (2 * t), z };
}

/** Does the segment a-b cross the box, on the floor plan? */
export function crosses(a: Vec3, b: Vec3, s: Solid): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const i of [0, 2] as const) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) {
      if (a[i] <= s.min[i] || a[i] >= s.max[i]) return false;
      continue;
    }
    const x = (s.min[i] - a[i]) / d;
    const y = (s.max[i] - a[i]) / d;
    t0 = Math.max(t0, Math.min(x, y));
    t1 = Math.min(t1, Math.max(x, y));
    if (t0 >= t1) return false;
  }
  return true;
}

/** Does the line of sight a-b go through the box? */
export function sightThrough(a: Vec3, b: Vec3, s: Solid): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const i of [0, 1, 2] as const) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) {
      if (a[i] <= s.min[i] || a[i] >= s.max[i]) return false;
      continue;
    }
    const x = (s.min[i] - a[i]) / d;
    const y = (s.max[i] - a[i]) / d;
    t0 = Math.max(t0, Math.min(x, y));
    t1 = Math.min(t1, Math.max(x, y));
    if (t0 >= t1) return false;
  }
  return true;
}

/**
 * The way from a to b on the floor, round the furniture: corners of the solids, shortest first. Null when there is none.
 * An end inside a solid (a seat in its chair) is reached from the side of that solid nearest to it, so the
 * walk goes round the chair to its front and only then in, instead of straight through everything.
 */
export function routeRound(a: Vec3, b: Vec3, solids: readonly Solid[]): Vec3[] | null {
  const walls = solids.filter(blocks);
  const pad = 0.35;
  const own = (p: Vec3) => walls.find((s) => inBox(p, s));
  const [inA, inB] = [own(a), own(b)];
  if (inA && inA === inB) return [a, b];
  if (inA || inB) {
    const start = inA ? outside(a, inA, b, walls, pad) : a;
    const end = inB ? outside(b, inB, a, walls, pad) : b;
    if (!start || !end) return null;
    const middle = routeRound(start, end, walls);
    if (!middle) return null;
    return [...(inA ? [a] : []), ...middle, ...(inB ? [b] : [])];
  }
  const free = (p: Vec3, q: Vec3) => !walls.some((s) => crosses(p, q, s));
  if (free(a, b)) return [a, b];
  const nodes: Vec3[] = [a, b];
  for (const s of walls) {
    for (const x of [s.min[0] - pad, s.max[0] + pad]) for (const z of [s.min[2] - pad, s.max[2] + pad]) {
      const p: Vec3 = [x, a[1], z];
      if (!walls.some((w) => inBox(p, w))) nodes.push(p);
    }
  }
  const best = nodes.map(() => Infinity);
  const prev = nodes.map(() => -1);
  const done = nodes.map(() => false);
  best[0] = 0;
  for (;;) {
    let i = -1;
    for (let k = 0; k < nodes.length; k++) if (!done[k] && (i < 0 || best[k] < best[i])) i = k;
    if (i < 0 || best[i] === Infinity) return null;
    if (i === 1) break;
    done[i] = true;
    for (let k = 0; k < nodes.length; k++) {
      if (done[k] || !free(nodes[i], nodes[k])) continue;
      const d = best[i] + flat(nodes[i], nodes[k]);
      if (d < best[k]) {
        best[k] = d;
        prev[k] = i;
      }
    }
  }
  const way: Vec3[] = [];
  for (let i = 1; i >= 0; i = prev[i]) way.unshift(nodes[i]);
  return way;
}

/** Where to step out of the solid `s` from `p` inside it: past its nearest side, on free floor; between two sides as near, the one towards `other`. */
function outside(p: Vec3, s: Solid, other: Vec3, walls: readonly Solid[], pad: number): Vec3 | null {
  const ways: { d: number; q: Vec3 }[] = [
    { d: p[0] - s.min[0], q: [s.min[0] - pad, p[1], p[2]] },
    { d: s.max[0] - p[0], q: [s.max[0] + pad, p[1], p[2]] },
    { d: p[2] - s.min[2], q: [p[0], p[1], s.min[2] - pad] },
    { d: s.max[2] - p[2], q: [p[0], p[1], s.max[2] + pad] },
  ];
  const free = ways.filter((w) => !walls.some((x) => inBox(w.q, x)));
  free.sort((x, y) => x.d - y.d + (flat(x.q, other) - flat(y.q, other)) * 1e-3);
  return free[0]?.q ?? null;
}

export const along = (route: readonly Vec3[], metres: number): Vec3 => {
  let left = metres;
  for (let i = 1; i < route.length; i++) {
    const d = flat(route[i - 1], route[i]);
    if (left <= d || i === route.length - 1) return d < 1e-9 ? route[i] : [lerp(route[i - 1][0], route[i][0], clamp(left / d)), route[i][1], lerp(route[i - 1][2], route[i][2], clamp(left / d))];
    left -= d;
  }
  return route[route.length - 1];
};
export const lengthOf = (route: readonly Vec3[]) => route.slice(1).reduce((n, p, i) => n + flat(route[i], p), 0);
/** Share of the way walked at a share of the time: mostly even, soft at both ends, as `pathAt` walks. */
export const walked = (t: number) => lerp(t, t * t * (3 - 2 * t), 0.7);
