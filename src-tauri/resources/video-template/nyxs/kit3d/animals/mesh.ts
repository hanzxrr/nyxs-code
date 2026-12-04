// A body from its muscles: rounded cones along the bones, melted into one skin, with the bones each bit of
// skin follows. Built once per animal; plain numbers, so it can be checked without drawing it.
import type { Vec3 } from "../math";

export type Joint = { name: string; parent?: string; at: Vec3 };

export type Muscle = {
  bone: string;
  a: Vec3;
  /** Default: a ball at `a`. */
  b?: Vec3;
  ra: number;
  rb?: number;
  /** Flattens it across (x) around its own middle: 0.8 is narrower. */
  sx?: number;
  /** The same up and down. */
  sy?: number;
  /** How far it melts into the rest, metres. */
  k?: number;
  color?: string;
  /** Also on the other side, with the bones that end in L turned into R. */
  both?: boolean;
  /** A separate skin ("body" by default): a jaw that opens. */
  part?: string;
  /** Bites into the rest instead of adding. */
  cut?: boolean;
};

export type Skin = {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** Which way the hair lies. */
  flow: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
};

type Prim = { bone: number; a: Vec3; b: Vec3; ra: number; rb: number; sx: number; sy: number; k: number; color: [number, number, number]; axis: Vec3; cut: boolean; min: Vec3; max: Vec3 };

const mirrored = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];
const otherSide = (bone: string) => (bone.endsWith("L") ? `${bone.slice(0, -1)}R` : bone);

export const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

function prims(joints: readonly Joint[], muscles: readonly Muscle[], part: string, base: string): Prim[] {
  const at = new Map(joints.map((j, i) => [j.name, i]));
  const out: Prim[] = [];
  for (const m of muscles) {
    if ((m.part ?? "body") !== part) continue;
    for (const right of m.both ? [false, true] : [false]) {
      const a = right ? mirrored(m.a) : m.a;
      const b = m.b ? (right ? mirrored(m.b) : m.b) : a;
      const bone = at.get(right ? otherSide(m.bone) : m.bone);
      if (bone === undefined) throw new Error(`No bone called ${m.bone}.`);
      const rb = m.rb ?? m.ra;
      const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...d);
      const r = Math.max(m.ra, rb) + (m.k ?? 0.03);
      out.push({
        bone, a, b, ra: m.ra, rb, sx: m.sx ?? 1, sy: m.sy ?? 1, k: m.k ?? 0.03, color: hexRgb(m.color ?? base), cut: m.cut ?? false,
        axis: hairOf(d, l),
        min: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r],
        max: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r],
      });
    }
  }
  return out;
}

/** Hair lies back along the body and down along the legs, whichever end a muscle starts from. */
function hairOf(d: Vec3, l: number): Vec3 {
  if (l < 1e-5) return [0, -0.25, -0.97];
  const s = d[1] * -0.6 + d[2] * -1 < 0 && Math.abs(d[2]) > Math.abs(d[1]) * 0.6 ? -1 : d[1] > 0 && Math.abs(d[1]) > Math.abs(d[2]) ? -1 : 1;
  return [(d[0] / l) * s, (d[1] / l) * s, (d[2] / l) * s];
}

/** Distance to a rounded cone (Inigo Quilez's), flattened around its middle. */
function distance(p: Prim, x0: number, y0: number, z0: number): number {
  const mx = (p.a[0] + p.b[0]) / 2;
  const my = (p.a[1] + p.b[1]) / 2;
  const x = mx + (x0 - mx) / p.sx;
  const y = my + (y0 - my) / p.sy;
  const s = Math.min(1, p.sx, p.sy);
  const bax = p.b[0] - p.a[0];
  const bay = p.b[1] - p.a[1];
  const baz = p.b[2] - p.a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const pax = x - p.a[0];
  const pay = y - p.a[1];
  const paz = z0 - p.a[2];
  if (l2 < 1e-10) return (Math.hypot(pax, pay, paz) - Math.max(p.ra, p.rb)) * s;
  const rr = p.ra - p.rb;
  const a2 = l2 - rr * rr;
  if (a2 <= 0) return (Math.hypot(pax, pay, paz) - p.ra) * s;
  const il2 = 1 / l2;
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const wx = pax * l2 - bax * yy;
  const wy = pay * l2 - bay * yy;
  const wz = paz * l2 - baz * yy;
  const x2 = wx * wx + wy * wy + wz * wz;
  const y2 = yy * yy * l2;
  const z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  let d: number;
  if (Math.sign(zz) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - p.rb;
  else if (Math.sign(yy) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - p.ra;
  else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - p.ra;
  return d * s;
}

function field(list: readonly Prim[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const p of list) {
    if (p.cut) continue;
    const v = distance(p, x, y, z);
    const h = Math.max(0, 1 - Math.abs(d - v) / p.k);
    d = Math.min(d, v) - h * h * p.k * 0.25;
  }
  for (const p of list) {
    if (!p.cut) continue;
    const v = -distance(p, x, y, z);
    const h = Math.max(0, 1 - Math.abs(d - v) / p.k);
    d = Math.max(d, v) + h * h * p.k * 0.25;
  }
  return d;
}

/** Colours a point of the skin: where it is and what its muscles say. */
export type Coat = (at: Vec3, color: [number, number, number], normal: Vec3) => [number, number, number];

/** The skin over the muscles of a part, with cells of `cell` metres (naive surface nets, pulled onto the surface). */
export function skinOf(joints: readonly Joint[], muscles: readonly Muscle[], part: string, base: string, cell: number, coat?: Coat): Skin {
  const list = prims(joints, muscles, part, base);
  const lo: Vec3 = [0, 1, 2].map((i) => Math.min(...list.map((p) => p.min[i])) - cell * 2) as unknown as Vec3;
  const hi: Vec3 = [0, 1, 2].map((i) => Math.max(...list.map((p) => p.max[i])) + cell * 2) as unknown as Vec3;
  const lines = [0, 1, 2].map((axis) => {
    const out: number[] = [];
    for (let v = lo[axis]; ; ) {
      out.push(v);
      if (v > hi[axis]) break;
      v += cell;
    }
    return out;
  });
  const [xs, ys, zs] = lines;
  const n = lines.map((l) => l.length);
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const values = new Float32Array(n[0] * n[1] * n[2]);
  // In blocks: one far from the skin needs no more than its middle.
  const block = 4;
  for (let k0 = 0; k0 < n[2]; k0 += block) {
    const k1 = Math.min(n[2], k0 + block) - 1;
    for (let j0 = 0; j0 < n[1]; j0 += block) {
      const j1 = Math.min(n[1], j0 + block) - 1;
      const near = list.filter((p) => ys[j1] >= p.min[1] - cell && ys[j0] <= p.max[1] + cell && zs[k1] >= p.min[2] - cell && zs[k0] <= p.max[2] + cell);
      for (let i0 = 0; i0 < n[0]; i0 += block) {
        const i1 = Math.min(n[0], i0 + block) - 1;
        const half = Math.hypot(xs[i1] - xs[i0], ys[j1] - ys[j0], zs[k1] - zs[k0]) / 2;
        const middle = near.length ? field(near, (xs[i0] + xs[i1]) / 2, (ys[j0] + ys[j1]) / 2, (zs[k0] + zs[k1]) / 2) : 1;
        const far = Math.abs(middle) > half * 1.35 + cell * 0.5;
        for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) values[at(i, j, k)] = far ? middle : field(near, xs[i], ys[j], zs[k]);
      }
    }
  }
  const vertex = new Int32Array(values.length).fill(-1);
  const pos: number[] = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let k = 0; k < n[2] - 1; k++) {
    for (let j = 0; j < n[1] - 1; j++) {
      for (let i = 0; i < n[0] - 1; i++) {
        const v = corner.map(([a, b, c]) => values[at(i + a, j + b, k + c)]);
        const inside = v.filter((q) => q < 0).length;
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
          sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
          sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
          count++;
        }
        vertex[at(i, j, k)] = pos.length / 3;
        pos.push(xs[i] + (sx / count) * (xs[i + 1] - xs[i]), ys[j] + (sy / count) * (ys[j + 1] - ys[j]), zs[k] + (sz / count) * (zs[k + 1] - zs[k]));
      }
    }
  }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < n[2] - 1; k++) {
    for (let j = 1; j < n[1] - 1; j++) {
      for (let i = 1; i < n[0] - 1; i++) {
        const v = values[at(i, j, k)] < 0;
        if (v !== values[at(i + 1, j, k)] < 0) quad(vertex[at(i, j - 1, k - 1)], vertex[at(i, j, k - 1)], vertex[at(i, j, k)], vertex[at(i, j - 1, k)], !v);
        if (v !== values[at(i, j + 1, k)] < 0) quad(vertex[at(i - 1, j, k - 1)], vertex[at(i - 1, j, k)], vertex[at(i, j, k)], vertex[at(i, j, k - 1)], !v);
        if (v !== values[at(i, j, k + 1)] < 0) quad(vertex[at(i - 1, j - 1, k)], vertex[at(i, j - 1, k)], vertex[at(i, j, k)], vertex[at(i - 1, j, k)], !v);
      }
    }
  }
  const count = pos.length / 3;
  const positions = new Float32Array(pos);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const flow = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const solid = list.filter((p) => !p.cut);
  for (let i = 0; i < count; i++) {
    let x = positions[i * 3];
    let y = positions[i * 3 + 1];
    let z = positions[i * 3 + 2];
    const e = cell * 0.25;
    const near = list.filter((p) => x >= p.min[0] - cell && x <= p.max[0] + cell && y >= p.min[1] - cell && y <= p.max[1] + cell && z >= p.min[2] - cell && z <= p.max[2] + cell);
    const use = near.length ? near : list;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    for (let pass = 0; pass < 2; pass++) {
      const d = field(use, x, y, z);
      nx = field(use, x + e, y, z) - field(use, x - e, y, z);
      ny = field(use, x, y + e, z) - field(use, x, y - e, z);
      nz = field(use, x, y, z + e) - field(use, x, y, z - e);
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      if (pass === 0) {
        const move = Math.max(-cell * 0.6, Math.min(cell * 0.6, d));
        x -= nx * move;
        y -= ny * move;
        z -= nz * move;
      }
    }
    positions.set([x, y, z], i * 3);
    normals.set([nx, ny, nz], i * 3);
    // What is nearest rules; what is almost as near has its say, as far as the two melt into each other.
    const bones = new Map<number, number>();
    const c = [0, 0, 0];
    const f = [0, 0, 0];
    let total = 0;
    const ds = solid.map((p) => distance(p, x, y, z));
    const best = Math.min(...ds);
    solid.forEach((p, q) => {
      const reach = 0.16 * p.k + cell * 0.6;
      const w = Math.exp(-(ds[q] - best) / reach);
      const wide = Math.exp(-(ds[q] - best) / (p.k * 0.5 + cell * 1.5));
      for (let a = 0; a < 3; a++) f[a] += p.axis[a] * wide;
      if (w < 0.004) return;
      bones.set(p.bone, (bones.get(p.bone) ?? 0) + w);
      const wc = Math.exp(-(ds[q] - best) / (cell * 0.9));
      for (let a = 0; a < 3; a++) {
        c[a] += p.color[a] * wc;
      }
      total += wc;
    });
    // The inside of a bite has its own colour.
    for (const p of list) {
      if (!p.cut) continue;
      const wc = Math.exp(-Math.abs(distance(p, x, y, z)) / (cell * 0.7)) * 3;
      if (wc < 0.05) continue;
      for (let a = 0; a < 3; a++) c[a] += p.color[a] * wc;
      total += wc;
    }
    const top = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, b) => s + b[1], 0);
    top.forEach(([bone, w], q) => {
      skinIndex[i * 4 + q] = bone;
      skinWeight[i * 4 + q] = w / sum;
    });
    const color: [number, number, number] = [c[0] / total, c[1] / total, c[2] / total];
    colors.set(coat ? coat([x, y, z], color, [nx, ny, nz]) : color, i * 3);
    const fl = Math.hypot(f[0], f[1], f[2]) || 1;
    flow.set([f[0] / fl, f[1] / fl, f[2] / fl], i * 3);
  }
  return { positions, normals, colors, flow, skinIndex, skinWeight, index: new Uint32Array(index) };
}
