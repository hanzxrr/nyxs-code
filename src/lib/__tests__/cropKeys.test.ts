import { describe, expect, it } from "vitest";
import { cropKey, moveCrop, zoomCrop } from "@/lib/artifacts/design/cropKeys";

describe("cropping a picture from the keyboard", () => {
  it("moves the picture under the window, never past its edge", () => {
    // The picture moves right: the window shows more of its left side.
    expect(moveCrop([10, 10, 10, 10], 4, 0)).toEqual([10, 14, 10, 6]);
    expect(moveCrop([10, 10, 10, 2], 5, 0)).toEqual([10, 12, 10, 0]);
    expect(moveCrop([0, 0, 0, 0], 3, 3)).toEqual([0, 0, 0, 0]);
  });

  it("zooms around the window's middle and stays on the picture", () => {
    const [t, r, b, l] = zoomCrop([0, 0, 0, 0], 110, 110, 1.1);
    expect(110 - l - r).toBeCloseTo(100);
    expect(l).toBeCloseTo(5);
    expect(t).toBeCloseTo(b);
    expect(zoomCrop([5, 5, 5, 5], 110, 110, 1 / 1.1).map((v) => Math.round(v * 10) / 10)).toEqual([0, 0, 0, 0]);
  });

  it("reads arrows (Shift for ten), plus and minus, done and Ctrl+Z to cancel", () => {
    const none = { ctrl: false, alt: false, shift: false };
    expect(cropKey("ArrowLeft", none)).toEqual({ move: [-1, 0] });
    expect(cropKey("ArrowDown", { ...none, shift: true })).toEqual({ move: [0, 10] });
    expect(cropKey("=", none)).toEqual({ zoom: 1.1 });
    expect(cropKey("Escape", none)).toBe("done");
    expect(cropKey("z", { ...none, ctrl: true })).toBe("cancel");
    expect(cropKey("a", none)).toBeNull();
  });
});
