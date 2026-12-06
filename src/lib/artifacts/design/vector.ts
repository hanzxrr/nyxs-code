// A pencil stroke's points, for Claude's vector mode: the path the pencil makes ("M x y" then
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
