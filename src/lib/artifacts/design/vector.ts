// A pencil stroke's points, for the vector mode: the path the pencil makes ("M x y" then
// "C c1 c2 end" segments) as anchors with their handles, edited and written back.

export interface Anchor {
  x: number;
  y: number;
  /** The handle toward the previous anchor (the incoming curve's second control). */
  in?: { x: number; y: number };
  /** The handle toward the next anchor (the outgoing curve's first control). */
  out?: { x: number; y: number };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The anchors of a path made of M, L and C commands; null for any other path. */
export function parsePath(d: string): Anchor[] | null {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g);
  if (!tokens || !/^M$/i.test(tokens[0])) return null;
  const anchors: Anchor[] = [];
  let i = 0;
  let cmd = "";
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      // Only absolute moves, lines and curves: the pencil's own commands.
      if (!/^[MLC]$/.test(cmd)) return null;
    }
    if (cmd === "M" || cmd === "L") {
      const x = num();
      const y = num();
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      anchors.push({ x, y });
    } else if (cmd === "C") {
      const c1 = { x: num(), y: num() };
      const c2 = { x: num(), y: num() };
      const end = { x: num(), y: num() };
      if (![c1.x, c1.y, c2.x, c2.y, end.x, end.y].every(Number.isFinite) || !anchors.length) return null;
      anchors[anchors.length - 1].out = c1;
      anchors.push({ ...end, in: c2 });
    } else return null;
  }
  return anchors.length ? anchors : null;
}

/** The path of anchors: a curve between two where either has a handle, a line otherwise. */
export function writePath(anchors: Anchor[]): string {
  if (!anchors.length) return "";
  let d = `M${r1(anchors[0].x)} ${r1(anchors[0].y)}`;
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1];
    const b = anchors[i];
    if (!a.out && !b.in) d += ` L${r1(b.x)} ${r1(b.y)}`;
    else {
      const c1 = a.out ?? a;
      const c2 = b.in ?? b;
      d += ` C${r1(c1.x)} ${r1(c1.y)} ${r1(c2.x)} ${r1(c2.y)} ${r1(b.x)} ${r1(b.y)}`;
    }
  }
  return d;
}

/** Moves an anchor with its handles. */
export function moveAnchor(anchors: Anchor[], i: number, dx: number, dy: number): Anchor[] {
  return anchors.map((a, n) =>
    n !== i
      ? a
      : {
          x: a.x + dx,
          y: a.y + dy,
          ...(a.in ? { in: { x: a.in.x + dx, y: a.in.y + dy } } : {}),
          ...(a.out ? { out: { x: a.out.x + dx, y: a.out.y + dy } } : {}),
        },
  );
}

/** Whether an anchor's handles line up through it (a smooth point). */
export function isSmooth(a: Anchor): boolean {
  if (!a.in || !a.out) return false;
  const v1 = { x: a.in.x - a.x, y: a.in.y - a.y };
  const v2 = { x: a.out.x - a.x, y: a.out.y - a.y };
  const cross = v1.x * v2.y - v1.y * v2.x;
  const l = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  return l > 0 && Math.abs(cross) / l < 0.05 && v1.x * v2.x + v1.y * v2.y < 0;
}

/** Moves one handle; on a smooth point the other turns with it, keeping its own length. */
export function moveHandle(anchors: Anchor[], i: number, which: "in" | "out", x: number, y: number): Anchor[] {
  return anchors.map((a, n) => {
    if (n !== i) return a;
    const smooth = isSmooth(a);
    const next: Anchor = { ...a, [which]: { x, y } };
    const other = which === "in" ? "out" : "in";
    const o = a[other];
    if (smooth && o) {
      const len = Math.hypot(o.x - a.x, o.y - a.y);
      const vx = a.x - x;
      const vy = a.y - y;
      const l = Math.hypot(vx, vy) || 1;
      next[other] = { x: a.x + (vx / l) * len, y: a.y + (vy / l) * len };
    }
    return next;
  });
}

/** Turns a point between smooth (handles in line, a third of the way to its neighbours) and
 *  corner (no handles). */
export function toggleSmooth(anchors: Anchor[], i: number): Anchor[] {
  const a = anchors[i];
  if (!a) return anchors;
  if (a.in || a.out) return anchors.map((p, n) => (n === i ? { x: p.x, y: p.y } : p));
  const prev = anchors[i - 1] ?? a;
  const next = anchors[i + 1] ?? a;
  const dx = (next.x - prev.x) / 6;
  const dy = (next.y - prev.y) / 6;
  return anchors.map((p, n) => (n === i ? { x: p.x, y: p.y, ...(i > 0 ? { in: { x: p.x - dx, y: p.y - dy } } : {}), ...(i < anchors.length - 1 ? { out: { x: p.x + dx, y: p.y + dy } } : {}) } : p));
}

/** Deletes a point; its neighbours keep their handles. A stroke keeps at least two points. */
export function deleteAnchor(anchors: Anchor[], i: number): Anchor[] {
  if (anchors.length <= 2) return anchors;
  return anchors.filter((_, n) => n !== i);
}

/** The anchors and handles' box, for the stroke's new size after an edit. */
export function anchorsBounds(anchors: Anchor[]): { x: number; y: number; w: number; h: number } {
  const pts = anchors.flatMap((a) => [a, a.in, a.out].filter(Boolean) as { x: number; y: number }[]);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const shiftAnchors = (anchors: Anchor[], dx: number, dy: number): Anchor[] => anchors.map((_, i) => i).reduce((acc, i) => moveAnchor(acc, i, dx, dy), anchors);

type P = { x: number; y: number };
const lerp = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A segment's four points: a line's controls sit on its ends. */
function segment(anchors: Anchor[], i: number): [P, P, P, P] {
  const a = anchors[i];
  const b = anchors[i + 1];
  return [a, a.out ?? a, b.in ?? b, b];
}

function pointAt([p0, p1, p2, p3]: [P, P, P, P], t: number): P {
  const q0 = lerp(p0, p1, t);
  const q1 = lerp(p1, p2, t);
  const q2 = lerp(p2, p3, t);
  return lerp(lerp(q0, q1, t), lerp(q1, q2, t), t);
}

/** The place on the stroke nearest to `p`, within `reach`: its segment, where along it (0..1)
 *  and the point; undefined when the stroke is farther. */
export function nearestOnPath(anchors: Anchor[], p: P, reach: number): { seg: number; t: number; at: P } | undefined {
  let best: { seg: number; t: number; at: P; d: number } | undefined;
  for (let i = 0; i < anchors.length - 1; i++) {
    const s = segment(anchors, i);
    for (let k = 1; k < 64; k++) {
      const t = k / 64;
      const at = pointAt(s, t);
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d <= reach && (!best || d < best.d)) best = { seg: i, t, at, d };
    }
  }
  return best && { seg: best.seg, t: best.t, at: { x: r1(best.at.x), y: r1(best.at.y) } };
}

/** Adds a point on segment `seg` at `t`, splitting its curve so the stroke keeps its shape. */
export function insertAnchor(anchors: Anchor[], seg: number, t: number): Anchor[] {
  const a = anchors[seg];
  const b = anchors[seg + 1];
  if (!a || !b) return anchors;
  const round = (q: P) => ({ x: r1(q.x), y: r1(q.y) });
  if (!a.out && !b.in) {
    const at = round(lerp(a, b, t));
    return [...anchors.slice(0, seg + 1), at, ...anchors.slice(seg + 1)];
  }
  const [p0, p1, p2, p3] = segment(anchors, seg);
  const q0 = lerp(p0, p1, t);
  const q1 = lerp(p1, p2, t);
  const q2 = lerp(p2, p3, t);
  const r0 = lerp(q0, q1, t);
  const r2 = lerp(q1, q2, t);
  const mid: Anchor = { ...round(lerp(r0, r2, t)), in: round(r0), out: round(r2) };
  return [...anchors.slice(0, seg), { ...a, out: round(q0) }, mid, { ...b, in: round(q2) }, ...anchors.slice(seg + 2)];
}

/** Moves one handle alone: the point's other handle stays (Alt breaks a smooth point). */
export function moveHandleAlone(anchors: Anchor[], i: number, which: "in" | "out", x: number, y: number): Anchor[] {
  return anchors.map((a, n) => (n === i ? { ...a, [which]: { x, y } } : a));
}

/** Pulls handles out of a point toward `p` (Alt-drag on a point): the outgoing one there, the
 *  incoming one mirrored, so the point turns smooth. */
export function pullHandles(anchors: Anchor[], i: number, p: P): Anchor[] {
  return anchors.map((a, n) => {
    if (n !== i) return a;
    const out = { x: r1(p.x), y: r1(p.y) };
    const inn = { x: r1(2 * a.x - p.x), y: r1(2 * a.y - p.y) };
    return { x: a.x, y: a.y, ...(n > 0 ? { in: inn } : {}), ...(n < anchors.length - 1 ? { out } : {}) };
  });
}
