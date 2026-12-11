import { describe, expect, it } from "vitest";
import type { MascotMood } from "@/lib/mascotMood";
import { BANDI_FRAMES, BANDI_LOOP, BANDI_VIEW, bandiFrame, bandiFrameIndex } from "@/lib/mascot/bandiFrames";

const MOODS: MascotMood[] = [
  "intro", "wave", "rest", "think", "search", "code", "celebrate", "surprised", "sad", "shy", "sleep",
  "commit", "waiting", "review", "browser", "plan", "orchestrate", "voice", "compact", "video",
];

describe("bandiFrame", () => {
  it.each(MOODS)("draws every frame of %s inside the grid", (mood) => {
    const { x, y, w, h } = BANDI_VIEW;
    for (let t = 0; t < BANDI_FRAMES; t++) {
      const rects = bandiFrame(mood, t);
      expect(rects.length).toBeGreaterThan(0);
      for (const [rx, ry, rw, rh, , a] of rects) {
        expect(rx).toBeGreaterThanOrEqual(x);
        expect(ry).toBeGreaterThanOrEqual(y);
        expect(rx + rw).toBeLessThanOrEqual(x + w);
        expect(ry + rh).toBeLessThanOrEqual(y + h);
        expect(a).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the body in the same place across moods, so a change of mood doesn't jump", () => {
    // The mask's top-left cell: the widest dark row, two cells under the head's top.
    const maskOf = (mood: MascotMood) => bandiFrame(mood, 0).find(([, , w, h, c]) => w >= 16 && h === 3 && c === "#2D3036");
    for (const mood of MOODS) expect(maskOf(mood)?.slice(0, 2)).toEqual([10, 7]);
  });
});

describe("bandiFrameIndex", () => {
  it("plays the 43 frames, then loops the whole or its own stretch", () => {
    expect(bandiFrameIndex("think", 10)).toBe(10);
    expect(bandiFrameIndex("think", BANDI_FRAMES + 2)).toBe(2);
    const [from, to] = BANDI_LOOP.sleep!;
    for (let t = BANDI_FRAMES; t < BANDI_FRAMES + 60; t++) {
      const f = bandiFrameIndex("sleep", t);
      expect(f).toBeGreaterThanOrEqual(from);
      expect(f).toBeLessThanOrEqual(to);
    }
  });
});
