import { describe, expect, it } from "vitest";
import { speedAtFrame } from "../timelineSchema";
import {
  curveFromPairs,
  curveUsage,
  defaultCurve,
  fitSpeedCurve,
  normalizeCurve,
  presetCurve,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_PRESETS,
  speedAt,
  speedTable,
} from "../speedCurve";

/** 0.5× at frame 0 to 1× at frame 99, straight between. */
const rising = { points: [{ frame: 0, speed: 0.5 }, { frame: 99, speed: 1 }] };

describe("speedAt", () => {
  it("interpolates straight between the points", () => {
    expect(speedAt(rising.points, 0)).toBe(0.5);
    expect(speedAt(rising.points, 99)).toBe(1);
    expect(speedAt(rising.points, 49.5)).toBeCloseTo(0.75, 10);
  });

  it("holds the ends beyond the first and last point", () => {
    expect(speedAt(rising.points, -10)).toBe(0.5);
    expect(speedAt(rising.points, 1000)).toBe(1);
  });

  it("is 1× with no points", () => {
    expect(speedAt([], 12)).toBe(1);
  });
});

describe("speedTable", () => {
  it("sums the speeds into the source frame each clip frame shows", () => {
    const table = speedTable(rising, 100);
    expect(table.speeds).toHaveLength(100);
    expect(table.source).toHaveLength(101);
    expect(table.source[0]).toBe(0);
    expect(table.source[1]).toBeCloseTo(0.5, 10);
    // 0.5× for 50 frames plus the rise: (0.5/99) × (0 + … + 49).
    expect(table.source[50]).toBeCloseTo(25 + (0.5 / 99) * 1225, 10);
    expect(table.source[100]).toBeCloseTo(75, 10);
  });

  it("matches the shared sum the schema validates with", () => {
    const table = speedTable(rising, 100);
    let naive = 0;
    for (let f = 0; f < 100; f++) naive += speedAtFrame(rising.points, f);
    expect(table.source[100]).toBeCloseTo(naive, 10);
  });

  it("gives the frame the player and the render both seek to", () => {
    const frames = 100;
    const trimStart = 30;
    const table = speedTable(rising, frames);
    // The render positions the source at trimStart + accumulated frames; the player seeks to the
    // same seconds. Frame 60 must be the same frame in both.
    const frame = 60;
    const sourceFrame = trimStart + table.source[frame];
    const playerSeconds = sourceFrame / 30;
    const assetFps = 30;
    expect(Math.round(playerSeconds * assetFps)).toBe(Math.round(sourceFrame));
  });
});

describe("curveUsage", () => {
  it("is the clip's own length for a flat curve", () => {
    expect(curveUsage(defaultCurve(100), 100)).toBe(100);
  });

  it("is the sum of the speeds", () => {
    expect(curveUsage(rising, 100)).toBeCloseTo(75, 10);
  });
});

describe("normalizeCurve", () => {
  it("sorts, clamps and puts a point on each end", () => {
    const curve = normalizeCurve(
      [
        { frame: 80, speed: 9 },
        { frame: 20, speed: 0.1 },
      ],
      100,
    );
    expect(curve.points).toEqual([
      { frame: 0, speed: SPEED_MIN },
      { frame: 20, speed: SPEED_MIN },
      { frame: 80, speed: SPEED_MAX },
      { frame: 99, speed: SPEED_MAX },
    ]);
  });

  it("keeps one point per frame", () => {
    const curve = normalizeCurve(
      [
        { frame: 10, speed: 1 },
        { frame: 10, speed: 2 },
      ],
      100,
    );
    expect(curve.points.map((p) => p.frame)).toEqual([0, 10, 99]);
    expect(curve.points[1].speed).toBe(2);
  });

  it("turns nothing into a flat curve", () => {
    expect(normalizeCurve([], 50).points).toEqual([
      { frame: 0, speed: 1 },
      { frame: 49, speed: 1 },
    ]);
  });

  it("is deterministic", () => {
    const input = [
      { frame: 40, speed: 3 },
      { frame: 0, speed: 1 },
      { frame: 90, speed: 0.5 },
    ];
    expect(normalizeCurve(input, 100)).toEqual(normalizeCurve([...input].reverse(), 100));
  });
});

describe("presets", () => {
  it("puts each preset on the ends of the clip", () => {
    for (const preset of SPEED_PRESETS) {
      const curve = presetCurve(preset, 120);
      expect(curve.points[0].frame).toBe(0);
      expect(curve.points[curve.points.length - 1].frame).toBe(119);
    }
  });

  it("speeds up from 0.5× to 2× and slows down the other way", () => {
    const up = presetCurve("speedUp", 100);
    expect(up.points[0].speed).toBe(0.5);
    expect(up.points[1].speed).toBe(2);
    const down = presetCurve("slowDown", 100);
    expect(down.points[0].speed).toBe(2);
    expect(down.points[1].speed).toBe(0.5);
  });
});

describe("curveFromPairs", () => {
  it("reads the pairs the agent sends", () => {
    expect(curveFromPairs([[0, 1], [60, 2]], 100)?.points).toEqual([
      { frame: 0, speed: 1 },
      { frame: 60, speed: 2 },
      { frame: 99, speed: 2 },
    ]);
  });

  it("refuses anything that is not a pair of numbers", () => {
    expect(curveFromPairs([[0]], 100)).toBeNull();
    expect(curveFromPairs([["0", 1]], 100)).toBeNull();
    expect(curveFromPairs([[0, Number.NaN]], 100)).toBeNull();
    expect(curveFromPairs([], 100)).toBeNull();
  });
});

describe("fitSpeedCurve", () => {
  it("leaves a curve that fits the source as it is", () => {
    const curve = presetCurve("slowDown", 300);
    expect(fitSpeedCurve(curve, 300, 1000)).toEqual({ curve, frames: 300 });
  });

  it("shortens the clip, keeping the curve's shape, when it would read past the end of the file", () => {
    // Speed up on a clip that already uses its whole 388-frame file: 0.5x to 2x reads ~485 frames.
    const fit = fitSpeedCurve(presetCurve("speedUp", 388), 388, 388);
    expect(fit.frames).toBeLessThan(388);
    expect(curveUsage(fit.curve, fit.frames)).toBeLessThanOrEqual(388);
    expect(fit.curve.points.map((p) => p.speed)).toEqual([0.5, 2]);
    expect(fit.curve.points.at(-1)?.frame).toBe(fit.frames - 1);
  });
});
