import { describe, expect, it } from "vitest";
import { alignKeys, numberAt, opsAt, opsMatrix, parseEasing, parseTransform, progressAt, Unsupported, type Key, type Op, type Timing } from "../motion";

const linear = parseEasing("linear");
const timing = (t: Partial<Timing>): Timing => ({ duration: 2, delay: 0, iterations: Infinity, direction: "normal", fill: "none", ...t });

describe("transforms", () => {
  it("reads CSS and the SVG attribute alike", () => {
    expect(opsMatrix(parseTransform("translate(10px, 5px) scale(2)"))).toEqual([2, 0, 0, 2, 10, 5]);
    expect(opsMatrix(parseTransform("translate(10 5) scale(2 3)"))).toEqual([2, 0, 0, 3, 10, 5]);
    expect(parseTransform("none")).toEqual([]);
  });
  it("turns around a point when the attribute names one", () => {
    const [, , , , x, y] = opsMatrix(parseTransform("rotate(90 10 0)"));
    expect([Math.round(x), Math.round(y)]).toEqual([10, -10]);
  });
  it("refuses what it can't place", () => {
    expect(() => parseTransform("translateX(50%)")).toThrow(Unsupported);
    expect(() => parseTransform("rotateX(20deg)")).toThrow(Unsupported);
    expect(() => parseTransform("translate(calc(1px + 2px), 0)")).toThrow(Unsupported);
  });
  it("mixes a pair by its functions, with none as each one at rest", () => {
    const key = (at: number, text: string): Key<Op[]> => ({ at, value: parseTransform(text), easing: linear });
    expect(opsMatrix(opsAt(alignKeys([key(0, "none"), key(1, "translateX(20px) scale(3)")]), 0.5))).toEqual([2, 0, 0, 2, 10, 0]);
    expect(opsMatrix(opsAt(alignKeys([key(0, "translateX(10px)"), key(0.5, "translateY(10px)"), key(1, "none")]), 0.25))).toEqual([1, 0, 0, 1, 5, 5]);
    expect(() => alignKeys([key(0, "rotate(2deg)"), key(1, "scale(2)")])).toThrow(Unsupported);
  });
});

describe("timing", () => {
  it("starts part of the way in with a negative delay, and waits with a positive one", () => {
    expect(progressAt(timing({ delay: -0.5 }), 0)).toBe(0.25);
    expect(progressAt(timing({ delay: 1 }), 0.5)).toBeNull();
    expect(progressAt(timing({ delay: 1, fill: "both" }), 0.5)).toBe(0);
  });
  it("comes back on the odd turns when it alternates", () => {
    expect(progressAt(timing({ direction: "alternate" }), 2.5)).toBe(0.75);
    expect(progressAt(timing({ direction: "alternate-reverse" }), 0.5)).toBe(0.75);
    expect(progressAt(timing({ direction: "reverse" }), 0.5)).toBe(0.75);
  });
  it("ends where its last turn ended, or lets go", () => {
    expect(progressAt(timing({ iterations: 2, fill: "forwards" }), 9)).toBe(1);
    expect(progressAt(timing({ iterations: 2, fill: "forwards", direction: "alternate" }), 9)).toBe(0);
    expect(progressAt(timing({ iterations: 2 }), 9)).toBeNull();
  });
  it("eases as CSS does", () => {
    expect(parseEasing("ease-in-out")(0.5)).toBeCloseTo(0.5, 4);
    expect(parseEasing("ease-out")(0.25)).toBeCloseTo(0.3783, 3);
    expect(parseEasing("steps(4)")(0.49)).toBe(0.25);
    expect(parseEasing("steps(4, start)")(0.1)).toBe(0.25);
    expect(parseEasing("steps(3)")(1)).toBe(1);
    expect(() => parseEasing("linear(0, 1)")).toThrow(Unsupported);
  });
  it("finds the pair of keys it is between", () => {
    const keys: Key<number>[] = [{ at: 0, value: 0, easing: linear }, { at: 0.5, value: 1, easing: linear }, { at: 1, value: 0, easing: linear }];
    expect(numberAt(keys, 0.25)).toBe(0.5);
    expect(numberAt(keys, 0.75)).toBe(0.5);
    expect(numberAt(keys, 1)).toBe(0);
  });
});
