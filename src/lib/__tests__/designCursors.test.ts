import { describe, expect, it } from "vitest";
import { resizeCursor, rotateCursor } from "@/lib/artifacts/design/cursors";

describe("the canvas's handle cursors", () => {
  it("turn with the object, a step every 45 degrees", () => {
    expect(resizeCursor("nw")).toBe("nwse-resize");
    expect(resizeCursor("ne")).toBe("nesw-resize");
    expect(resizeCursor("n")).toBe("ns-resize");
    expect(resizeCursor("e")).toBe("ew-resize");
    expect(resizeCursor("e", 90)).toBe("ns-resize");
    expect(resizeCursor("e", 45)).toBe("nwse-resize");
    expect(resizeCursor("nw", 90)).toBe("nesw-resize");
  });

  it("rotate with an arc arrow, turned for its corner and the object", () => {
    expect(rotateCursor("ne")).toContain("rotate%280%2012%2012%29");
    expect(rotateCursor("sw", 30)).toContain("rotate%28210%2012%2012%29");
    expect(rotateCursor("se")).toMatch(/\) 12 12, grab$/);
  });
});
