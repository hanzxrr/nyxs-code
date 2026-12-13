// The geometry of the canvas's tools: pencil strokes fitted to cubic Bézier
// curves (Schneider's method, 1.25 px of tolerance at the current zoom), snapping to the edges and
// centres of other pieces (8 px on screen), and lines held to 45° steps with Shift.

type P = [number, number];

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const len = (a: P) => Math.hypot(a[0], a[1]);
const norm = (a: P): P => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const dist = (a: P, b: P) => len(sub(a, b));

type Bez = [P, P, P, P];

function bez(b: Bez, t: number): P {
  const u = 1 - t;
  return [
    u * u * u * b[0][0] + 3 * u * u * t * b[1][0] + 3 * u * t * t * b[2][0] + t * t * t * b[3][0],
    u * u * u * b[0][1] + 3 * u * u * t * b[1][1] + 3 * u * t * t * b[2][1] + t * t * t * b[3][1],
  ];
}

function bezD1(b: Bez, t: number): P {
  const u = 1 - t;
  return [
    3 * u * u * (b[1][0] - b[0][0]) + 6 * u * t * (b[2][0] - b[1][0]) + 3 * t * t * (b[3][0] - b[2][0]),
    3 * u * u * (b[1][1] - b[0][1]) + 6 * u * t * (b[2][1] - b[1][1]) + 3 * t * t * (b[3][1] - b[2][1]),
  ];
}

function bezD2(b: Bez, t: number): P {
  const u = 1 - t;
  return [6 * u * (b[2][0] - 2 * b[1][0] + b[0][0]) + 6 * t * (b[3][0] - 2 * b[2][0] + b[1][0]), 6 * u * (b[2][1] - 2 * b[1][1] + b[0][1]) + 6 * t * (b[3][1] - 2 * b[2][1] + b[1][1])];
}

function chordParams(pts: P[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map((x) => x / total);
}

function generate(pts: P[], u: number[], t1: P, t2: P): Bez {
  const first = pts[0];
  const last = pts[pts.length - 1];
  const c = [
    [0, 0],
    [0, 0],
  ];
  const x = [0, 0];
  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const b1 = 3 * t * (1 - t) * (1 - t);
    const b2 = 3 * t * t * (1 - t);
    const a1 = mul(t1, b1);
    const a2 = mul(t2, b2);
    c[0][0] += dot(a1, a1);
    c[0][1] += dot(a1, a2);
    c[1][0] = c[0][1];
    c[1][1] += dot(a2, a2);
    const b0 = (1 - t) ** 3;
    const b3 = t ** 3;
    const tmp = sub(pts[i], add(mul(first, b0 + b1), mul(last, b2 + b3)));
    x[0] += dot(a1, tmp);
    x[1] += dot(a2, tmp);
  }
  const det = c[0][0] * c[1][1] - c[1][0] * c[0][1];
  let alpha1 = det ? (x[0] * c[1][1] - x[1] * c[0][1]) / det : 0;
  let alpha2 = det ? (c[0][0] * x[1] - c[1][0] * x[0]) / det : 0;
  const segLen = dist(first, last);
  const eps = 1e-6 * segLen;
  if (alpha1 < eps || alpha2 < eps) alpha1 = alpha2 = segLen / 3;
  return [first, add(first, mul(t1, alpha1)), add(last, mul(t2, alpha2)), last];
}

function maxError(pts: P[], b: Bez, u: number[]): { err: number; at: number } {
  let err = 0;
  let at = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bez(b, u[i]), pts[i]) ** 2;
    if (d > err) {
      err = d;
      at = i;
    }
  }
  return { err, at };
}

function reparam(b: Bez, pts: P[], u: number[]): number[] {
  return u.map((t, i) => {
    const d = sub(bez(b, t), pts[i]);
    const d1 = bezD1(b, t);
    const d2 = bezD2(b, t);
    const den = dot(d1, d1) + dot(d, d2);
    return den ? Math.min(1, Math.max(0, t - dot(d, d1) / den)) : t;
  });
}

function fit(pts: P[], t1: P, t2: P, tol: number, out: Bez[], depth = 0): void {
  if (pts.length === 2) {
    const d = dist(pts[0], pts[1]) / 3;
    out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]);
    return;
  }
  let u = chordParams(pts);
  let b = generate(pts, u, t1, t2);
  let { err, at } = maxError(pts, b, u);
  if (err < tol * tol) {
    out.push(b);
    return;
  }
  if (err < (tol * 4) ** 2) {
    for (let i = 0; i < 4; i++) {
      u = reparam(b, pts, u);
      b = generate(pts, u, t1, t2);
      ({ err, at } = maxError(pts, b, u));
      if (err < tol * tol) {
        out.push(b);
        return;
      }
    }
  }
  if (depth > 24) {
    out.push(b);
    return;
  }
  const center = norm(sub(pts[at - 1], pts[at + 1]));
  fit(pts.slice(0, at + 1), t1, center, tol, out, depth + 1);
  fit(pts.slice(at), mul(center, -1), t2, tol, out, depth + 1);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A pencil stroke's points as a smooth path ("M … C …"), within `tolerance` px. */
export function fitStroke(points: P[], tolerance: number): string {
  const pts = points.filter((p, i) => i === 0 || dist(p, points[i - 1]) > 0.01);
  if (!pts.length) return "";
  if (pts.length === 1) return `M${r1(pts[0][0])} ${r1(pts[0][1])} L${r1(pts[0][0] + 0.1)} ${r1(pts[0][1])}`;
  const curves: Bez[] = [];
  const t1 = norm(sub(pts[1], pts[0]));
  const t2 = norm(sub(pts[pts.length - 2], pts[pts.length - 1]));
  let tol = tolerance;
  fit(pts, t1, t2, tol, curves);
  // Too many pieces: loosen the fit (up to 16×).
  while (curves.length > 400 && tol < tolerance * 16) {
    tol *= 2;
    curves.length = 0;
    fit(pts, t1, t2, tol, curves);
  }
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (const c of curves) d += ` C${r1(c[1][0])} ${r1(c[1][1])} ${r1(c[2][0])} ${r1(c[2][1])} ${r1(c[3][0])} ${r1(c[3][1])}`;
  return d;
}

/** A line's end held to the nearest of 8 directions (Shift). */
export function snap45(x0: number, y0: number, x1: number, y1: number): [number, number] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l = Math.hypot(dx, dy);
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return [x0 + Math.cos(a) * l, y0 + Math.sin(a) * l];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapGuide {
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  /** An equal-spacing marker (the gap it measures), not an alignment line. */
  gap?: number;
}

/** Where a box would sit with equal gaps to its neighbours on each axis, for the spacing guides:
 *  between its nearest neighbour on each side, past the pair before it at that pair's gap, or before
 *  the pair after it. Only boxes sharing its band on the other axis count, and a box around it is a
 *  bound, not a neighbour; the gaps are whole pixels and at least 1. Each axis's move is kept when
 *  it's within `threshold`. */
export function equalSpacing(box: Box, targets: Box[], threshold: number): { x?: number; y?: number; guides: SnapGuide[] } {
  const out: { x?: number; y?: number; guides: SnapGuide[] } = { guides: [] };
  for (const axis of ["x", "y"] as const) {
    const pos = (b: Box) => (axis === "x" ? b.x : b.y);
    const end = (b: Box) => (axis === "x" ? b.x + b.w : b.y + b.h);
    const lo = (b: Box) => (axis === "x" ? b.y : b.x);
    const hi = (b: Box) => (axis === "x" ? b.y + b.h : b.x + b.w);
    const size = axis === "x" ? box.w : box.h;
    const [m, b] = [lo(box), hi(box)];
    const band = targets.filter((t) => lo(t) < b && hi(t) > m);
    const around = (t: Box) => pos(t) <= pos(box) && end(t) >= end(box);
    const wrap = band.filter(around).reduce<Box | null>((k, t) => (k === null || (axis === "x" ? t.w < k.w : t.h < k.h) ? t : k), null);
    const near = band.filter((t) => !around(t) && (!wrap || (pos(t) >= pos(wrap) && end(t) <= end(wrap))));
    const mid = (pos(box) + end(box)) / 2;
    const before = near.filter((t) => (pos(t) + end(t)) / 2 < mid);
    const after = near.filter((t) => (pos(t) + end(t)) / 2 >= mid);
    const last = (list: Box[]) => list.reduce<Box | null>((k, t) => (k === null || end(t) > end(k) ? t : k), null);
    const first = (list: Box[]) => list.reduce<Box | null>((k, t) => (k === null || pos(t) < pos(k) ? t : k), null);
    const A = last(before);
    const M = A && last(before.filter((t) => t !== A && end(t) <= pos(A)));
    const D = first(after);
    const V = D && first(after.filter((t) => t !== D && pos(t) >= end(D)));
    // Where a marker sits across: the middle of what the two boxes share with the band.
    const across = (k: Box | null, j: Box | null) => {
      const top = Math.max(k ? lo(k) : m, j ? lo(j) : m);
      const bottom = Math.min(k ? hi(k) : b, j ? hi(j) : b);
      return top <= bottom ? (top + bottom) / 2 : (m + b) / 2;
    };
    const mark = (from: number, to: number, at: number, gap = Math.round(to - from)): SnapGuide => ({ axis: axis === "x" ? "y" : "x", at, from, to, gap });
    const options: { adjust: number; between: boolean; guides: SnapGuide[] }[] = [];
    if (A && D) {
      const half = (pos(D) - end(A) - size) / 2;
      const at = Math.round(end(A) + half);
      if (Math.round(at - end(A)) >= 1 && Math.round(pos(D) - at - size) >= 1) options.push({ adjust: at - pos(box), between: true, guides: [mark(end(A), at, across(A, null)), mark(at + size, pos(D), across(null, D))] });
    }
    // Nothing else of the band inside the pair's gap (a box spanning it all doesn't count).
    const clear = (from: number, to: number) => !near.some((t) => pos(t) < to && end(t) > from && !(pos(t) <= from && end(t) >= to));
    if (A && M && clear(end(M), pos(A))) {
      const gap = pos(A) - end(M);
      const at = Math.round(end(A) + gap);
      if (Math.round(gap) >= 1 && Math.round(at - end(A)) >= 1) {
        const pair = mark(end(M), pos(A), across(M, A));
        options.push({ adjust: at - pos(box), between: false, guides: [pair, mark(end(A), at, across(A, null), pair.gap)] });
      }
    }
    if (D && V && clear(end(D), pos(V))) {
      const gap = pos(V) - end(D);
      const at = Math.round(pos(D) - gap - size);
      if (Math.round(gap) >= 1 && Math.round(pos(D) - at - size) >= 1) {
        const pair = mark(end(D), pos(V), across(D, V));
        options.push({ adjust: at - pos(box), between: false, guides: [mark(at + size, pos(D), across(null, D), pair.gap), pair] });
      }
    }
    let best: (typeof options)[number] | null = null;
    for (const o of options) {
      const a = Math.abs(o.adjust);
      if (a > threshold) continue;
      if (!best || a < Math.abs(best.adjust) - 0.5 || (Math.abs(a - Math.abs(best.adjust)) <= 0.5 && o.between && !best.between)) best = o;
    }
    if (best) {
      out[axis] = best.adjust;
      out.guides.push(...best.guides);
    }
  }
  return out;
}

/** Moves a box onto the nearest edge or centre of `targets` within `threshold` (canvas units), on
 *  each axis; returns the move and the guide lines to draw. */
export function snapBox(box: Box, targets: Box[], threshold: number): { dx: number; dy: number; guides: SnapGuide[] } {
  const xs = [box.x, box.x + box.w / 2, box.x + box.w];
  const ys = [box.y, box.y + box.h / 2, box.y + box.h];
  let best = { dx: 0, dy: 0, ex: threshold + 1, ey: threshold + 1, gx: NaN, gy: NaN };
  for (const t of targets) {
    for (const tx of [t.x, t.x + t.w / 2, t.x + t.w])
      for (const x of xs) {
        const e = Math.abs(tx - x);
        if (e < best.ex) best = { ...best, ex: e, dx: tx - x, gx: tx };
      }
    for (const ty of [t.y, t.y + t.h / 2, t.y + t.h])
      for (const y of ys) {
        const e = Math.abs(ty - y);
        if (e < best.ey) best = { ...best, ey: e, dy: ty - y, gy: ty };
      }
  }
  // Equal spacing wins over an edge when it's closer; when they land within half a pixel of each
  // other, both show.
  const sp = equalSpacing(box, targets, threshold);
  const lineX = best.ex <= threshold;
  const lineY = best.ey <= threshold;
  const spaceX = sp.x !== undefined && (!lineX || Math.abs(sp.x) <= best.ex + 0.5);
  const spaceY = sp.y !== undefined && (!lineY || Math.abs(sp.y) <= best.ey + 0.5);
  const bothX = spaceX && lineX && Math.abs(Math.abs(sp.x ?? 0) - best.ex) <= 0.5;
  const bothY = spaceY && lineY && Math.abs(Math.abs(sp.y ?? 0) - best.ey) <= 0.5;
  const dx = spaceX ? (sp.x ?? 0) : lineX ? best.dx : 0;
  const dy = spaceY ? (sp.y ?? 0) : lineY ? best.dy : 0;
  const guides: SnapGuide[] = [];
  const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
  for (const g of sp.guides) {
    // A marker of an axis whose spacing didn't win doesn't show.
    if (g.axis === "y" ? !spaceX : !spaceY) continue;
    guides.push({ ...g, at: g.at + (g.axis === "y" ? dy : dx) });
  }
  if ((!spaceX || bothX) && lineX) {
    const near = targets.filter((t) => [t.x, t.x + t.w / 2, t.x + t.w].some((v) => Math.abs(v - best.gx) < 0.5));
    const ys2 = [moved.y, moved.y + moved.h, ...near.flatMap((t) => [t.y, t.y + t.h])];
    guides.push({ axis: "x", at: best.gx, from: Math.min(...ys2), to: Math.max(...ys2) });
  }
  if ((!spaceY || bothY) && lineY) {
    const near = targets.filter((t) => [t.y, t.y + t.h / 2, t.y + t.h].some((v) => Math.abs(v - best.gy) < 0.5));
    const xs2 = [moved.x, moved.x + moved.w, ...near.flatMap((t) => [t.x, t.x + t.w])];
    guides.push({ axis: "y", at: best.gy, from: Math.min(...xs2), to: Math.max(...xs2) });
  }
  return { dx, dy, guides };
}

/** Snaps a point (a line's end, a box's corner being drawn) to the edges and centres. */
export function snapPoint(x: number, y: number, targets: Box[], threshold: number): { x: number; y: number; guides: SnapGuide[] } {
  const r = snapBox({ x, y, w: 0, h: 0 }, targets, threshold);
  return { x: x + r.dx, y: y + r.dy, guides: r.guides };
}

/** Whether two boxes overlap. */
export const intersects = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Whether `inner` lies wholly in `outer`. */
export const contains = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

/** A box from two corners. */
export const boxFrom = (x0: number, y0: number, x1: number, y1: number): Box => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });

/** The bounding box of a path's numbers (the pencil's, made of M and C commands). */
export function pathBounds(d: string): Box {
  const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  if (!xs.length) return { x: 0, y: 0, w: 0, h: 0 };
  return boxFrom(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
}

/** Moves every point of a path by (dx, dy). */
export function shiftPath(d: string, dx: number, dy: number): string {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (n) => String(r1(Number(n) + (i++ % 2 === 0 ? dx : dy))));
}

/** Scales every point of a path by (sx, sy). */
export function scalePath(d: string, sx: number, sy: number): string {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (n) => String(r1(Number(n) * (i++ % 2 === 0 ? sx : sy))));
}

/** The point (x, y) turned `deg` degrees clockwise around (cx, cy). */
export function turnPoint(x: number, y: number, cx: number, cy: number, deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}

/** The point as a piece turned `deg` degrees around the middle of its box sees it: where it would
 *  be with the piece straight. */
export const pointInTurned = (x: number, y: number, box: Box, deg: number) => turnPoint(x, y, box.x + box.w / 2, box.y + box.h / 2, -deg);

/** A turned piece's box after a resize made on it as if it were straight (`next`, from `box`),
 *  moved so the edges that weren't dragged stay where they are drawn: a piece turns around its
 *  middle, and the resize moved it. */
export function resizedTurned(box: Box, next: Box, deg: number): Box {
  const at = turnPoint(next.x + next.w / 2, next.y + next.h / 2, box.x + box.w / 2, box.y + box.h / 2, deg);
  return { ...next, x: at.x - next.w / 2, y: at.y - next.h / 2 };
}

/** The upright box a piece turned `deg` degrees around its middle takes up. */
export function turnedBounds(box: Box, deg = 0): Box {
  if (!deg) return box;
  const a = (deg * Math.PI) / 180;
  const w = Math.abs(box.w * Math.cos(a)) + Math.abs(box.h * Math.sin(a));
  const h = Math.abs(box.w * Math.sin(a)) + Math.abs(box.h * Math.cos(a));
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}
