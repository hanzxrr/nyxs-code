import { afterEach, describe, expect, it } from "vitest";
import { headingTo, onScreen, tipAt, unionBox } from "@/lib/artifacts/design/followNyxs";
import { nyxsWorkOn, noteNyxsWork, resetNyxsWork, settle, START_MS } from "@/lib/artifacts/design/nyxsWork";
import { publishBusyChats } from "@/lib/busyChats";

const view = { x: 0, y: 0, zoom: 1 };
const size = { w: 1000, h: 600 };

describe("following Nyxs on the canvas", () => {
  it("knows what's on screen and which way the rest is", () => {
    expect(onScreen({ x: 900, y: 100, w: 400, h: 300 }, view, size)).toBe(true);
    expect(onScreen({ x: 1200, y: 100, w: 400, h: 300 }, view, size)).toBe(false);
    // Zoomed out to half and panned: the screen covers 2000×1200 from (-200, -100).
    expect(onScreen({ x: 1700, y: 0, w: 100, h: 100 }, { x: 100, y: 50, zoom: 0.5 }, size)).toBe(true);
    expect(headingTo([{ x: 1500, y: 200, w: 400, h: 300 }], view, size)).toBe("e");
    expect(headingTo([{ x: -900, y: 200, w: 400, h: 300 }], view, size)).toBe("w");
    expect(headingTo([{ x: 300, y: 900, w: 400, h: 300 }], view, size)).toBe("s");
    expect(headingTo([{ x: 300, y: -900, w: 400, h: 300 }], view, size)).toBe("n");
    expect(unionBox([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 5, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 30, h: 15 });
  });

  it("shows no tip for 3 s, then a new one every 5 s", () => {
    expect(tipAt(2999, 6)).toBe(-1);
    expect(tipAt(3000, 6)).toBe(0);
    expect(tipAt(8000, 6)).toBe(1);
    expect(tipAt(3000 + 6 * 5000, 6)).toBe(0);
  });
});

describe("Nyxs at work on a design", () => {
  afterEach(() => {
    publishBusyChats(new Set());
    resetNyxsWork();
  });

  it("lasts until the chat's turn ends, and lists the artboards it touched", () => {
    publishBusyChats(new Set(["c1"]));
    noteNyxsWork("d1", "c1", "b1");
    noteNyxsWork("d1", "c1", "b2");
    noteNyxsWork("d1", "c1", "b1");
    expect(nyxsWorkOn("d1")).toMatchObject({ working: true, touched: ["b2", "b1"], seq: 3 });
    publishBusyChats(new Set());
    expect(nyxsWorkOn("d1").working).toBe(false);
  });

  it("gives a new chat's id to the ask sent before it had one", () => {
    noteNyxsWork("d1", null);
    publishBusyChats(new Set(["new"]));
    expect(nyxsWorkOn("d1").working).toBe(true);
    publishBusyChats(new Set());
    expect(nyxsWorkOn("d1").working).toBe(false);
  });

  it("ends an ask whose chat never started", () => {
    noteNyxsWork("d1", "c9", undefined, 1000);
    settle(1000 + START_MS);
    expect(nyxsWorkOn("d1").working).toBe(false);
  });
});
