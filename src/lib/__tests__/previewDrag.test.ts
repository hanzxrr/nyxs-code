// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const placed = vi.fn();
let at: { x: number; y: number; width: number; height: number } | null = null;
const invoke = vi.fn();
vi.mock("@/lib/ipc", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("@/lib/previewWebview", () => ({
  setPreviewWebviewBounds: (tab: string, b: unknown) => placed(tab, b),
  placedPreviewAt: () => at,
}));

import { endPanelDrag, followPanelDrag, pageColor } from "../previewDrag";
import { isPanelDragging, onPanelDragEnd, setPanelDragging } from "../panelDrag";

/** The panel of a 2000 px window, `width` wide. */
const box = (width: number) => ({ x: 2000 - width, y: 100, width, height: 900 });
const frames = (n: number) => vi.advanceTimersByTime(n * 16);
const sent = () => placed.mock.calls.map(([, b]) => b as { x: number; width: number; pageWidth: number });

describe("followPanelDrag", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout", "clearTimeout"] });
    placed.mockReset();
    at = box(800);
  });
  afterEach(() => {
    endPanelDrag("t");
    vi.useRealTimers();
  });

  it("asks the page for its width first and moves the window once the edge is on screen", () => {
    followPanelDrag("t", box(900));
    frames(1);
    expect(sent()).toEqual([{ ...box(800), pageWidth: 900 }]);
    frames(4);
    expect(sent().at(-1)).toEqual({ ...box(900), pageWidth: 900 });
  });

  it("gives the window every step of the edge and the page a width at a pace", () => {
    for (let i = 1; i <= 20; i++) {
      followPanelDrag("t", box(800 + i * 10));
      frames(1);
    }
    frames(6);
    expect(new Set(sent().map((b) => b.width)).size).toBe(21);
    expect(new Set(sent().map((b) => b.pageWidth)).size).toBeLessThan(13);
    expect(sent().at(-1)).toEqual({ ...box(1000), pageWidth: 1000 });
  });

  it("waits less when the panel narrows, so the page isn't left over the chat", () => {
    const framesTo = (to: number) => {
      placed.mockReset();
      followPanelDrag("t", box(to));
      let n = 0;
      while (sent().at(-1)?.width !== to && n < 20) {
        frames(1);
        n++;
      }
      return n;
    };
    const wider = framesTo(900);
    expect(framesTo(700)).toBeLessThan(wider);
  });

  it("sends nothing more while the edge is still, nor once it's let go", () => {
    followPanelDrag("t", box(900));
    frames(10);
    const n = placed.mock.calls.length;
    frames(10);
    expect(placed).toHaveBeenCalledTimes(n);
    followPanelDrag("t", box(950));
    endPanelDrag("t");
    frames(10);
    expect(placed).toHaveBeenCalledTimes(n);
  });
});

describe("pageColor", () => {
  it("reads the color out of the page's answer, quoted or not", async () => {
    invoke.mockResolvedValueOnce('"rgb(32, 33, 36)"');
    expect(await pageColor("t")).toBe("rgb(32, 33, 36)");
    invoke.mockResolvedValueOnce("no page");
    expect(await pageColor("t")).toBeNull();
    invoke.mockRejectedValueOnce(new Error("gone"));
    expect(await pageColor("t")).toBeNull();
  });
});

describe("panelDrag", () => {
  it("tells when the edge is let go, once", () => {
    const end = vi.fn();
    const off = onPanelDragEnd(end);
    setPanelDragging(true);
    setPanelDragging(true);
    expect(isPanelDragging()).toBe(true);
    expect(end).not.toHaveBeenCalled();
    setPanelDragging(false);
    setPanelDragging(false);
    expect(end).toHaveBeenCalledTimes(1);
    off();
    setPanelDragging(true);
    setPanelDragging(false);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
