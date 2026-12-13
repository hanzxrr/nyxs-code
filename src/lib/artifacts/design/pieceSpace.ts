import { turnPoint, type Box } from "./geometry";
import type { Anchor } from "./vector";

// A piece's own coordinates (a stroke's points, from its box's corner) and the canvas's. The piece
// is drawn flipped inside its box, and the box turned around its middle.

/** A piece's box, and how it's turned and flipped. */
export interface PlacedBox extends Box {
  rotate?: number;
  flipX?: boolean;
  flipY?: boolean;
}

interface Point {
  x: number;
  y: number;
}

const straight = (p: PlacedBox) => !p.rotate && !p.flipX && !p.flipY;

/** Where a point of the piece is drawn on the canvas. */
export function fromPiece(q: Point, p: PlacedBox): Point {
  if (straight(p)) return { x: p.x + q.x, y: p.y + q.y };
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;
  return turnPoint(p.x + (p.flipX ? p.w - q.x : q.x), p.y + (p.flipY ? p.h - q.y : q.y), cx, cy, p.rotate ?? 0);
}

/** The point of the piece drawn at a point of the canvas. */
export function toPiece(at: Point, p: PlacedBox): Point {
  if (straight(p)) return { x: at.x - p.x, y: at.y - p.y };
  const s = turnPoint(at.x, at.y, p.x + p.w / 2, p.y + p.h / 2, -(p.rotate ?? 0));
  return { x: p.flipX ? p.x + p.w - s.x : s.x - p.x, y: p.flipY ? p.y + p.h - s.y : s.y - p.y };
}

/** A move on the canvas, as the piece's own points have to make it. */
export function moveInPiece(dx: number, dy: number, p: PlacedBox): Point {
  if (straight(p)) return { x: dx, y: dy };
  const s = turnPoint(dx, dy, 0, 0, -(p.rotate ?? 0));
  return { x: p.flipX ? -s.x : s.x, y: p.flipY ? -s.y : s.y };
}

/** The corner of a piece's new box, `inner` in the coordinates it has in `p`, for what's in it to
 *  stay where it's drawn: the piece turns and flips around its middle, which moves with the box. */
export function cornerOf(inner: Box, p: PlacedBox): Point {
  if (straight(p)) return { x: p.x + inner.x, y: p.y + inner.y };
  const mid = fromPiece({ x: inner.x + inner.w / 2, y: inner.y + inner.h / 2 }, p);
  return { x: mid.x - inner.w / 2, y: mid.y - inner.h / 2 };
}

/** The canvas box around a stroke's points and their handles, wherever they're drawn. */
export function pointsBox(anchors: Anchor[], p: PlacedBox): Box {
  const at = anchors.flatMap((a) => [a, a.in, a.out].filter((q) => !!q).map((q) => fromPiece(q, p)));
  const xs = at.map((q) => q.x);
  const ys = at.map((q) => q.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
