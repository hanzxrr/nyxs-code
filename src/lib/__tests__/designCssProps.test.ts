import { describe, expect, it } from "vitest";
import { camel, decomposeTransform, kebab, parseInline, transformCss } from "@/lib/artifacts/design/cssProps";
import { tweakLabel, tweakSections } from "@/lib/artifacts/design/tweaks";

describe("design css props", () => {
  it("converts property names both ways", () => {
    expect(kebab("textDecorationColor")).toBe("text-decoration-color");
    expect(camel("text-decoration-color")).toBe("textDecorationColor");
    expect(camel("-webkit-line-clamp")).toBe("WebkitLineClamp");
    expect(kebab("WebkitLineClamp")).toBe("-webkit-line-clamp");
  });

  it("reads a style attribute, parentheses included", () => {
    expect(parseInline("color: red; background: url(a;b.png) no-repeat;  --x: 1 ;")).toEqual([
      ["color", "red"],
      ["background", "url(a;b.png) no-repeat"],
      ["--x", "1"],
    ]);
  });

  it("splits a computed transform into move, rotate and scale and back", () => {
    const t = decomposeTransform("matrix(0, 2, -2, 0, 10, 20)");
    expect(t).toEqual({ x: 10, y: 20, rotate: 90, scaleX: 2, scaleY: 2 });
    expect(transformCss(t)).toBe("translate(10px, 20px) rotate(90deg) scale(2, 2)");
    expect(transformCss(decomposeTransform("none"))).toBeNull();
  });
});

describe("tweaks", () => {
  it("names variables and groups those sharing a first word", () => {
    expect(tweakLabel("--accent-color")).toBe("Accent color");
    const vars = ["--card-bg", "--card-radius", "--accent", "--gap"].map((name) => ({ name }));
    expect(tweakSections(vars).map((g) => [g.section, g.vars.map((v) => v.name)])).toEqual([
      ["card", ["--card-bg", "--card-radius"]],
      ["", ["--accent", "--gap"]],
    ]);
    // A short list stays in one group.
    expect(tweakSections(vars.slice(0, 2))).toHaveLength(1);
  });
});
