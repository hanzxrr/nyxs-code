import { describe, expect, it } from "vitest";
import { gradientCss, hexToHsv, hsvToHex, parseGradient } from "@/lib/artifacts/design/colors";
import { colorRole, matchingStyle, mergeTypeStyles, type TypeStyle } from "@/lib/artifacts/design/designColors";

const style = (kind: string, fontSize: string, fontWeight = "400"): TypeStyle => ({ kind, fontFamily: '"Inter", sans-serif', fontSize, lineHeight: "24px", fontWeight, fontStyle: "normal", letterSpacing: "normal", textTransform: "none" });

describe("type styles", () => {
  it("keeps the first of each kind across artboards", () => {
    const merged = mergeTypeStyles([[style("heading1", "40px"), style("body", "16px")], null, [style("heading1", "32px"), style("button", "14px", "600")]]);
    expect(merged.map((s) => `${s.kind} ${s.fontSize}`)).toEqual(["heading1 40px", "body 16px", "button 14px"]);
  });

  it("names the style a text matches by family, size, weight and line height", () => {
    const styles = [style("heading1", "40px", "700"), style("body", "16px")];
    expect(matchingStyle(styles, { fontFamily: "Inter, system-ui", fontSize: "16px", fontWeight: "400", lineHeight: "24px" })?.kind).toBe("body");
    expect(matchingStyle(styles, { fontFamily: "Inter", fontSize: "17px", fontWeight: "400", lineHeight: "24px" })).toBeUndefined();
  });
});

describe("fill gradients", () => {
  it("reads a computed linear gradient, its angle and stops", () => {
    const g = parseGradient("linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)");
    expect(g).toEqual({ kind: "linear", angle: 90, stops: [{ color: "rgb(255, 0, 0)", at: 0 }, { color: "rgb(0, 0, 255)", at: 100 }] });
    expect(gradientCss(g!)).toBe("linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)");
  });

  it("reads 'to' sides, stops without positions and radial gradients", () => {
    expect(parseGradient("linear-gradient(to right, #fff, #000)")).toMatchObject({ angle: 90, stops: [{ at: 0 }, { at: 100 }] });
    const r = parseGradient("radial-gradient(circle, rgb(255, 255, 255) 0%, rgb(0, 0, 0) 100%)");
    expect(r?.kind).toBe("radial");
    expect(gradientCss(r!)).toBe("radial-gradient(circle, rgb(255, 255, 255) 0%, rgb(0, 0, 0) 100%)");
  });

  it("isn't fooled by a picture or a single color", () => {
    expect(parseGradient('url("a.png")')).toBeNull();
    expect(parseGradient("none")).toBeNull();
  });
});

describe("color editor", () => {
  it("goes between hex and hue, saturation and value", () => {
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv("#000000")).toEqual({ h: 0, s: 0, v: 0 });
    expect(hsvToHex(120, 1, 1)).toBe("#00ff00");
    expect(hsvToHex(210, 0.5, 0.8)).toBe("#6699cc");
    const { h, s, v } = hexToHsv("#4a8fe4");
    expect(hsvToHex(h, s, v)).toBe("#4a8fe4");
  });
});

describe("theme roles", () => {
  it("names colors as Claude's Theme tab: background, surface, text, muted, lines, accent", () => {
    expect(colorRole({ page: 1, fill: 1 }, "#faf9f5")).toBe("background");
    expect(colorRole({ fill: 3 }, "#f0eee6")).toBe("surface");
    expect(colorRole({ text: 9 }, "#141413")).toBe("text");
    expect(colorRole({ text: 2 }, "#87867f")).toBe("muted");
    expect(colorRole({ line: 4 }, "#dddddd")).toBe("lines");
    expect(colorRole({ fill: 1, text: 1 }, "#d97757")).toBe("accent");
  });
});
