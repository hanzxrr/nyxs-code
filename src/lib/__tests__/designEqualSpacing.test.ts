import { describe, expect, it } from "vitest";
import { equalSpacing, snapBox } from "@/lib/artifacts/design/geometry";

const box = (x: number, y: number, w = 100, h = 100) => ({ x, y, w, h });

describe("equal spacing while a box is moved", () => {
  it("sits between its nearest neighbours with the same gap on each side", () => {
    const r = equalSpacing(box(203, 0), [box(0, 0), box(400, 0)], 8);
    expect(r.x).toBe(-3);
    expect(r.guides.map((g) => g.gap)).toEqual([100, 100]);
  });

  it("follows the pair just before it at the pair's gap, not a farther box", () => {
    const r = equalSpacing(box(302, 0), [box(0, 0), box(150, 0), box(-700, 0)], 8);
    expect(r.x).toBe(-2);
    expect(r.guides.map((g) => g.gap)).toEqual([50, 50]);
  });

  it("takes a box around it as a bound, not a neighbour", () => {
    expect(equalSpacing(box(100, 100), [box(0, 0, 400, 400)], 8).x).toBeUndefined();
  });

  it("skips a pair with something inside its gap", () => {
    const r = equalSpacing(box(302, 0), [box(0, 0), box(150, 0), box(120, 0, 10, 10)], 8);
    expect(r.x).toBeUndefined();
  });

  it("shows the spacing and the edge line when they land together", () => {
    // The third box's top meets the others' top, and its gap equals theirs.
    const r = snapBox(box(302, 2), [box(0, 0), box(150, 0)], 8);
    expect(r.dx).toBe(-2);
    expect(r.dy).toBe(-2);
    expect(r.guides.some((g) => g.gap !== undefined)).toBe(true);
    expect(r.guides.some((g) => g.gap === undefined)).toBe(true);
  });
});
