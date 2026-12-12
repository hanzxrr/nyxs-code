// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onFrame } from "../frameClock";

/** Runs `ms` of a 240 Hz screen: a frame only comes when someone asked for it. */
function screen(ms: number) {
  vi.advanceTimersByTime(ms);
}

let asked = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
  asked = 0;
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => {
    asked++;
    const hz = 1000 / 240;
    const next = (Math.floor(performance.now() / hz) + 1) * hz;
    return setTimeout(() => run(performance.now()), next - performance.now());
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the frame clock", () => {
  it("draws about 30 times a second on a 240 Hz screen, and asks for no other frame", () => {
    const run = vi.fn();
    const off = onFrame(30, run);
    screen(2000);
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(56);
    expect(run.mock.calls.length).toBeLessThanOrEqual(62);
    expect(asked).toBeLessThanOrEqual(run.mock.calls.length + 1);
    off();
  });

  it("draws everything in the same frames, whenever each one started", () => {
    const a: number[] = [];
    const b: number[] = [];
    const c: number[] = [];
    const offs = [onFrame(30, (t) => a.push(t))];
    screen(117);
    offs.push(onFrame(60, (t) => c.push(t)));
    screen(53);
    offs.push(onFrame(30, (t) => b.push(t)));
    screen(1000);
    expect(b.length).toBeGreaterThan(25);
    expect(b.every((t) => a.includes(t))).toBe(true);
    expect(a.filter((t) => t >= c[0]).every((t) => c.includes(t))).toBe(true);
    expect(c.length).toBeGreaterThan(55);
    offs.forEach((off) => off());
  });

  it("stops asking once nothing is left, and starts again", () => {
    onFrame(30, () => {})();
    asked = 0;
    screen(500);
    expect(asked).toBe(0);
    const run = vi.fn();
    const off = onFrame(60, run);
    screen(500);
    expect(run.mock.calls.length).toBeGreaterThan(25);
    off();
  });

  it("drops one that fails and keeps the rest moving", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn();
    const off = [onFrame(30, () => { throw new Error("no"); }), onFrame(30, run)];
    screen(500);
    expect(error).toHaveBeenCalledTimes(1);
    expect(run.mock.calls.length).toBeGreaterThan(10);
    off.forEach((o) => o());
    error.mockRestore();
  });
});
