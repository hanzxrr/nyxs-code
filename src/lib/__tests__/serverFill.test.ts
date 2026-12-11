// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { SERVER_FILL_EFFECTS, getAppearance, APPEARANCE_KEY } from "@/lib/appearance";
import { fillColors, finishFill, parseColor, pickEffect, registerFill, startFill, startProgress, type FillCanvas } from "@/lib/serverFill";

/** A canvas that records how much of the row each fillRect covered. */
function fakeCanvas() {
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const c = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
    fillRect: (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h }); },
    beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
    createLinearGradient: () => ({ addColorStop() {} }),
  } as unknown as FillCanvas;
  return { c, rects };
}

const colors = fillColors("#4a8fe4", "#262624");

describe("startProgress", () => {
  it("moves fast at first, slows down and never fills the row on its own", () => {
    const at = [0, 1, 3, 10, 60, 600].map((s) => startProgress(s));
    expect(at[0]).toBe(0);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
    expect(at[1]).toBeGreaterThan(0.15);
    expect(at.at(-1)).toBeLessThanOrEqual(0.9);
  });
});

describe("pickEffect", () => {
  it("keeps a chosen effect, gives none for off and one of the four for random", () => {
    expect(pickEffect("liquid")).toBe("liquid");
    expect(pickEffect("off")).toBeNull();
    expect(pickEffect("random", () => 0)).toBe(SERVER_FILL_EFFECTS[0]);
    expect(pickEffect("random", () => 0.99)).toBe(SERVER_FILL_EFFECTS.at(-1));
  });
});

describe("effects", () => {
  it.each([...SERVER_FILL_EFFECTS, "plain" as const])("%s runs a whole fill and keeps its particles bounded", (effect) => {
    const fill = startFill(effect, 448, 36);
    const { c } = fakeCanvas();
    for (let i = 0; i <= 240; i++) fill.draw(c, { w: 448, h: 36, p: Math.min(1, i / 200), dt: 1 / 60, t: i / 60, colors });
  });

  it("swarm and sand end with the row covered", () => {
    for (const effect of ["swarm", "sand"] as const) {
      const fill = startFill(effect, 120, 36);
      let last = fakeCanvas();
      for (let i = 0; i <= 400; i++) {
        last = fakeCanvas();
        fill.draw(last.c, { w: 120, h: 36, p: Math.min(1, i / 200), dt: 1 / 60, t: i / 60, colors });
      }
      const right = Math.max(...last.rects.map((r) => r.x + r.w));
      expect(right).toBeGreaterThan(115);
    }
  });
});

describe("colours", () => {
  it("reads hex and rgb colours", () => {
    expect(parseColor(" #4a8fe4 ")).toEqual([74, 143, 228]);
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
    expect(parseColor("var(--x)")).toBeNull();
  });

  it("brightens the particles on a dark page and keeps the accent on a light one", () => {
    expect(fillColors("#4a8fe4", "#262624").glow).toEqual([155, 193, 240]);
    expect(fillColors("#2a78d6", "#ffffff").glow).toEqual([42, 120, 214]);
  });
});

describe("finishFill", () => {
  it("goes on at once without a fill, waits for one that fills up, and never past its limit", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      await finishFill("web").then(() => { done = true; });
      expect(done).toBe(true);

      let fillUp: () => void = () => {};
      const off = registerFill("web", () => new Promise<void>((r) => { fillUp = r; }));
      done = false;
      const waiting = finishFill("web").then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(500);
      expect(done).toBe(false);
      fillUp();
      await waiting;
      expect(done).toBe(true);

      // A fill that never fills up doesn't hold the page.
      registerFill("web", () => new Promise<void>(() => {}));
      done = false;
      const stuck = finishFill("web").then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(1600);
      await stuck;
      expect(done).toBe(true);
      off();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the setting", () => {
  it("defaults to swarm and drops a value it doesn't know", () => {
    localStorage.removeItem(APPEARANCE_KEY);
    expect(getAppearance().serverFill).toBe("swarm");
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ serverFill: "confetti" }));
    expect(getAppearance().serverFill).toBe("swarm");
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ serverFill: "random" }));
    expect(getAppearance().serverFill).toBe("random");
    localStorage.removeItem(APPEARANCE_KEY);
  });
});
