import { describe, expect, it } from "vitest";
import { cropStyle, NO_CROP, panCrop, tidyCrop, zoomCrop } from "@/lib/artifacts/design/mediaCrop";

describe("a canvas picture's crop", () => {
  it("is left out when it's the whole picture, and kept in range otherwise", () => {
    expect(tidyCrop(NO_CROP)).toBeUndefined();
    expect(tidyCrop({ zoom: 80, x: -1, y: 0.123456789 })).toEqual({ zoom: 50, x: 0, y: 0.12346 });
  });

  it("draws the picture from its point, zoomed around it", () => {
    expect(cropStyle(undefined)).toEqual({});
    expect(cropStyle({ zoom: 2, x: 0.25, y: 0.5 })).toEqual({ objectPosition: "25% 50%", transform: "scale(2)", transformOrigin: "25% 50%" });
  });

  it("follows a drag and zooms within 1..50", () => {
    const moved = panCrop({ zoom: 2, x: 0.5, y: 0.5 }, 20, -10, 100, 100);
    expect(moved.x).toBeCloseTo(0.4);
    expect(moved.y).toBeCloseTo(0.55);
    expect(zoomCrop(NO_CROP, 0.5).zoom).toBe(1);
    expect(zoomCrop({ zoom: 40, x: 0.5, y: 0.5 }, 2).zoom).toBe(50);
  });
});
