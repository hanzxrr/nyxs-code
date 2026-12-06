import { describe, expect, it } from "vitest";
import { anchorsBounds, deleteAnchor, isSmooth, moveAnchor, moveHandle, parsePath, toggleSmooth, writePath } from "@/lib/artifacts/design/vector";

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
