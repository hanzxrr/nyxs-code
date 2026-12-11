import { describe, expect, it } from "vitest";
import { AVATAR_CREATURES, AVATAR_HUES, PIXEL_AVATARS, lensAt, parsePixelAvatar, pixelAvatarSvg, pixelAvatarUrl } from "@/lib/pixelAvatars";

describe("pixel avatars", () => {
  it("has every creature in every hue once", () => {
    expect(PIXEL_AVATARS).toHaveLength(AVATAR_CREATURES.length * AVATAR_HUES.length);
    expect(new Set(PIXEL_AVATARS.map((a) => a.id)).size).toBe(PIXEL_AVATARS.length);
  });

  it("never puts the same creature or hue side by side in a row", () => {
    for (let i = 1; i < PIXEL_AVATARS.length; i++) {
      if (i % AVATAR_CREATURES.length === 0) continue;
      expect(PIXEL_AVATARS[i].creature).not.toBe(PIXEL_AVATARS[i - 1].creature);
      expect(PIXEL_AVATARS[i].hue).not.toBe(PIXEL_AVATARS[i - 1].hue);
    }
  });

  it("reads back an avatar id, and nothing else", () => {
    expect(parsePixelAvatar("px-owl-3")).toEqual({ id: "px-owl-3", creature: "owl", hue: 3 });
    expect(parsePixelAvatar("px-dragon-3")).toBeNull();
    expect(parsePixelAvatar("px-owl-99")).toBeNull();
    expect(parsePixelAvatar("data:image/jpeg;base64,xx")).toBeNull();
  });

  it("draws the creature in its bright hue over the dark one", () => {
    const svg = pixelAvatarSvg({ creature: "cat", hue: 0 });
    expect(svg).toContain(`fill="${AVATAR_HUES[0][1]}"`);
    expect(svg).toContain(`fill="${AVATAR_HUES[0][0]}"`);
    expect(pixelAvatarUrl({ id: "px-cat-0", creature: "cat", hue: 0 })).toMatch(/^data:image\/svg\+xml,/);
  });

  it("draws the middle of the lens full size and the edges small and hidden", () => {
    expect(lensAt(0, 0, 472, 256)).toEqual({ scale: 1, x: 0, y: 0, opacity: 1 });
    const near = lensAt(60, 0, 472, 256);
    const far = lensAt(220, 0, 472, 256);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.opacity).toBe(1);
    expect(far.opacity).toBeLessThan(0.3);
    expect(far.x).toBeLessThan(220);
  });
});
