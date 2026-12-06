import { describe, expect, it } from "vitest";
import { dashFor, dashStyle, svgDash } from "@/lib/artifacts/design/strokeDash";

describe("a stroke's dash pattern", () => {
  it("is sized by the stroke's width", () => {
    expect(dashFor(2, "dashed")).toBe("6 6");
    expect(dashFor(2, "dotted")).toBe("1 5");
    expect(dashFor(2, "solid")).toBeNull();
  });

  it("is 6 4 or 1 3 on an artboard's SVG", () => {
    expect(svgDash("dashed")).toBe("6 4");
    expect(svgDash("dotted")).toBe("1 3");
    expect(svgDash("solid")).toBeNull();
  });

  it("reads back as the line style it draws", () => {
    expect(dashStyle("none")).toBe("solid");
    expect(dashStyle("6 6")).toBe("dashed");
    expect(dashStyle("6 4")).toBe("dashed");
    expect(dashStyle("1, 5")).toBe("dotted");
    expect(dashStyle("1 3")).toBe("dotted");
    expect(dashStyle("4 2 1")).toBeNull();
  });
});
