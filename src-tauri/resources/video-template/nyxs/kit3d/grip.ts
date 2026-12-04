// How a hand takes any drawing: the drawing is looked at around the hand, and the hand goes to its nearest
// edge with the fingers round it. Whoever draws the thing says nothing about it.
import { clamp, lerp, smoother } from "./math";
import type { P } from "./rig";

/** Too big for a hand: how far its sides are, and 0..1 how clearly it is. */
export type Big = { left: number; right: number; weight: number };

export type Grip = {
  /** Radians, where the fingers point: into the thing. */
  into: number;
  /** From the middle of the hand to the edge it's taken by. */
  edge: number;
  /** How far the fingers come over it. */
  span: number;
};

/** Units looked at around the hand, to each side. */
const REACH = 240;
/** Farther than this from every edge one hand can't grip it: it's for both. */
const FAR = 78;
const RAYS = 64;

/**
 * `solid` says whether the thing is at a point from the hand, and `elbow` is where the arm comes from, seen
 * from the hand. Null with nothing there.
 */
export function gripOf(solid: (x: number, y: number) => boolean, elbow: P): Grip | Big | null {
  // Right on the hand, or next to it: a stroke drawn a little aside is still held.
  let from: P | null = null;
  for (let r = 0; r <= 24 && !from; r += 3) {
    for (let i = 0; i < (r ? 16 : 1) && !from; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
      if (solid(p.x, p.y)) from = p;
    }
  }
  if (!from) return null;
  const start = from;
  const long = Math.hypot(elbow.x, elbow.y) || 1;
  const reach = (a: number) => {
    const x = Math.cos(a);
    const y = Math.sin(a);
    let d = 0;
    // A thin gap (the hole of a ring, a line drawn inside) isn't its edge.
    for (let gap = 0; d < REACH && gap < 8; d += 1) gap = solid(start.x + x * d, start.y + y * d) ? 0 : gap + 1;
    return Math.max(0, d - 8);
  };
  const rays = Array.from({ length: RAYS }, (_, i) => {
    const a = (i / RAYS) * Math.PI * 2;
    const d = reach(a);
    // Better across where it's narrow, and by the side the arm comes from.
    const side = (Math.cos(a) * elbow.x + Math.sin(a) * elbow.y) / long;
    return { a, d, cost: (d + 0.35 * Math.min(60, reach(a + Math.PI)) + 10) * (1 - 0.38 * side) };
  });
  const best = rays.reduce((m, r) => (r.cost < m.cost ? r : m));
  if (best.d > FAR) return { left: start.x - reach(Math.PI), right: start.x + reach(0), weight: smoother(clamp((best.d - FAR) / 30)) };
  // Its neighbours count too, so the hand turns little by little with the thing.
  let sx = 0;
  let sy = 0;
  let sd = 0;
  let total = 0;
  for (const r of rays) {
    if (Math.cos(r.a - best.a) < 0.7) continue;
    const w = Math.exp((best.cost - r.cost) / 3);
    sx += Math.cos(r.a) * w;
    sy += Math.sin(r.a) * w;
    sd += r.d * w;
    total += w;
  }
  const out = Math.atan2(sy, sx);
  const edge = sd / total + start.x * Math.cos(out) + start.y * Math.sin(out);
  const thick = sd / total + reach(out + Math.PI);
  // Over something small the fingers come only halfway, or they would hide it.
  const longest = Math.max(...rays.map((r) => r.d));
  const full = clamp(lerp(34, 52, (thick - 46) / 40), 34, 52);
  return { into: out + Math.PI, edge, span: lerp(Math.min(full, Math.max(18, thick * 0.4)), full, smoother(clamp((longest - 38) / 20))) };
}

const SCALE = 0.4;
let sheet: CanvasRenderingContext2D | null = null;

/** The grip of what `draw` draws. */
export function gripOfDrawing(draw: (c: CanvasRenderingContext2D) => void, elbow: P): Grip | Big | null {
  const size = REACH * 2 * SCALE;
  if (!sheet) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    sheet = canvas.getContext("2d", { willReadFrequently: true });
  }
  const c = sheet;
  if (!c) return null;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, size, size);
  c.setTransform(SCALE, 0, 0, SCALE, size / 2, size / 2);
  draw(c);
  c.restore();
  let data: Uint8ClampedArray;
  try {
    data = c.getImageData(0, 0, size, size).data;
  } catch {
    // A picture from another site can't be read: the canvas is of no more use.
    sheet = null;
    return null;
  }
  const solid = (x: number, y: number) => {
    const px = Math.round(size / 2 + x * SCALE);
    const py = Math.round(size / 2 + y * SCALE);
    return px >= 0 && py >= 0 && px < size && py < size && data[(py * size + px) * 4 + 3] > 110;
  };
  return gripOf(solid, elbow);
}
