import { describe, expect, it } from "vitest";
import { anchorsBounds, deleteAnchor, insertAnchor, isSmooth, moveAnchor, moveHandle, moveHandleAlone, nearestOnPath, parsePath, pullHandles, toggleSmooth, writePath } from "@/lib/artifacts/design/vector";

const d = "M0 0 C10 0 20 10 30 10 C40 10 50 0 60 0";

describe("vector mode", () => {
  it("reads a pencil stroke's anchors and writes them back", () => {
    const a = parsePath(d)!;
    expect(a).toHaveLength(3);
    expect(a[1]).toEqual({ x: 30, y: 10, in: { x: 20, y: 10 }, out: { x: 40, y: 10 } });
    expect(writePath(a)).toBe(d);
    expect(parsePath("M0 0 Q1 1 2 2")).toBeNull();
    expect(writePath(parsePath("M0 0 L10 10")!)).toBe("M0 0 L10 10");
  });

  it("moves a point with its handles, and a smooth point's handles together", () => {
    const a = parsePath(d)!;
    expect(isSmooth(a[1])).toBe(true);
    expect(moveAnchor(a, 1, 5, 5)[1]).toEqual({ x: 35, y: 15, in: { x: 25, y: 15 }, out: { x: 45, y: 15 } });
    const turned = moveHandle(a, 1, "out", 30, 20)[1];
    expect(turned.out).toEqual({ x: 30, y: 20 });
    expect(turned.in!.x).toBeCloseTo(30, 5);
    expect(turned.in!.y).toBeCloseTo(0, 5);
  });

  it("turns a point into a corner and back, and deletes points down to two", () => {
    const a = parsePath(d)!;
    const corner = toggleSmooth(a, 1);
    expect(corner[1]).toEqual({ x: 30, y: 10 });
    expect(toggleSmooth(corner, 1)[1].in).toBeDefined();
    const two = deleteAnchor(a, 1);
    expect(two).toHaveLength(2);
    expect(deleteAnchor(two, 0)).toHaveLength(2);
    expect(anchorsBounds(a)).toEqual({ x: 0, y: 0, w: 60, h: 10 });
  });
});

describe("adding and pulling points", () => {
  it("finds the stroke near a press and adds a point there that keeps the curve", () => {
    const a = parsePath(d)!;
    expect(nearestOnPath(a, { x: 30, y: 30 }, 6)).toBeUndefined();
    const hit = nearestOnPath(a, { x: 15, y: 6 }, 6)!;
    expect(hit.seg).toBe(0);
    const b = insertAnchor(a, hit.seg, hit.t);
    expect(b).toHaveLength(4);
    expect(b[1].x).toBeCloseTo(hit.at.x, 0);
    expect(isSmooth(b[1])).toBe(true);
    expect(b[0].out).not.toEqual(a[0].out);
  });

  it("adds a plain point on a straight segment", () => {
    expect(insertAnchor(parsePath("M0 0 L10 0")!, 0, 0.5)).toEqual([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }]);
  });

  it("moves a handle alone with Alt, and pulls mirrored handles out of a corner", () => {
    const a = parsePath(d)!;
    const alone = moveHandleAlone(a, 1, "in", 20, 20);
    expect(alone[1].out).toEqual(a[1].out);
    const pulled = pullHandles(parsePath("M0 0 L10 0 L20 0")!, 1, { x: 14, y: 4 });
    expect(pulled[1]).toEqual({ x: 10, y: 0, in: { x: 6, y: -4 }, out: { x: 14, y: 4 } });
  });
});
