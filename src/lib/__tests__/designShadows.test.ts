import { describe, expect, it } from "vitest";
import { parseShadows, shadowsCss, shadowSummary } from "@/lib/artifacts/design/shadows";

describe("design shadows", () => {
  it("reads computed box shadows, inset and several", () => {
    const list = parseShadows("rgba(0, 0, 0, 0.2) 0px 2px 8px 0px, rgba(255, 0, 0, 0.5) 0px 1px 2px -1px inset");
    expect(list).toEqual([
      { inset: false, x: 0, y: 2, blur: 8, spread: 0, color: "rgba(0, 0, 0, 0.2)" },
      { inset: true, x: 0, y: 1, blur: 2, spread: -1, color: "rgba(255, 0, 0, 0.5)" },
    ]);
    expect(shadowsCss(list)).toBe("0px 2px 8px 0px rgba(0, 0, 0, 0.2), inset 0px 1px 2px -1px rgba(255, 0, 0, 0.5)");
  });

  it("reads written shadows with the color last and text shadows", () => {
    expect(parseShadows("0 2px 8px 0 #00000033")[0]).toMatchObject({ x: 0, y: 2, blur: 8, spread: 0, color: "#00000033" });
    const text = parseShadows("rgb(0, 0, 0) 1px 1px 3px");
    expect(shadowsCss(text, true)).toBe("1px 1px 3px rgb(0, 0, 0)");
    expect(shadowSummary(text[0])).toBe("1, 1 · 3px");
  });

  it("is empty for none", () => {
    expect(parseShadows("none")).toEqual([]);
    expect(shadowsCss([])).toBeNull();
  });
});
