import { describe, expect, it } from "vitest";
import { cleanGuide, defaultGuide, effectiveGuide, guideBands, guideCount, onlyGuidesChanged } from "@/lib/artifacts/design/guides";
import type { DesignDoc } from "@/lib/artifacts/design/model";

describe("layout guides", () => {
  it("add columns by the artboard's width, rows that fit and an 8 px grid", () => {
    expect(defaultGuide("columns", 1440)).toEqual({ kind: "columns", count: 12, gutter: 24, margin: 80 });
    expect(defaultGuide("columns", 800)).toEqual({ kind: "columns", count: 8, gutter: 16, margin: 32 });
    expect(defaultGuide("columns", 390)).toEqual({ kind: "columns", count: 4, gutter: 12, margin: 16 });
    expect(defaultGuide("rows", 390)).toEqual({ kind: "rows", count: "auto", size: 8, gutter: 8 });
    expect(defaultGuide("grid", 390)).toEqual({ kind: "grid", size: 8 });
  });

  it("fill what's missing: stretched columns of 12, rows from the top, a faint red", () => {
    expect(effectiveGuide({ kind: "columns" })).toMatchObject({ align: "stretch", size: 64, gutter: 24, count: 12, margin: 0, offset: 0, color: "rgba(255, 0, 0, 0.1)" });
    expect(effectiveGuide({ kind: "rows" })).toMatchObject({ align: "start", size: 8, gutter: 8, count: "auto" });
  });

  it("count themselves: 12 columns or 4 rows when they stretch, else as many as fit past the offset", () => {
    expect(guideCount({ kind: "columns", count: "auto", align: "stretch" }, 1000)).toBe(12);
    expect(guideCount({ kind: "rows", count: "auto", align: "stretch" }, 1000)).toBe(4);
    // (100 − 20 + 10) / (20 + 10) = 3
    expect(guideCount({ kind: "rows", count: "auto", align: "start", size: 20, gutter: 10, offset: 20 }, 100)).toBe(3);
    // Centered ones don't take the offset off: (100 + 10) / 30 = 3.67 → 3
    expect(guideCount({ kind: "rows", count: "auto", align: "center", size: 20, gutter: 10, offset: 50 }, 100)).toBe(3);
    expect(guideCount({ kind: "rows", count: "auto", align: "start", size: 1, gutter: 0 }, 5000)).toBe(1000);
  });

  it("lay out stretched and sized bands", () => {
    const stretched = guideBands({ kind: "columns", count: 4, gutter: 12, margin: 16 }, 390);
    expect(stretched).toHaveLength(4);
    expect(stretched[0].at).toBe(16);
    expect(stretched[3].at + stretched[3].size).toBeCloseTo(374);
    expect(guideBands({ kind: "columns", count: 2, align: "end", size: 50, gutter: 10, offset: 5 }, 200)).toEqual([
      { at: 85, size: 50 },
      { at: 145, size: 50 },
    ]);
  });

  it("are kept within their ranges, at two decimals, with a valid color", () => {
    expect(cleanGuide({ kind: "columns", count: 99, gutter: 12.3456, margin: -4, offset: 9000, color: "url(x)" })).toEqual({ kind: "columns", count: 64, gutter: 12.35, margin: 0, offset: 8000 });
    expect(cleanGuide({ kind: "grid", size: 0, color: "#ff000033", hidden: true })).toEqual({ kind: "grid", size: 1, color: "#ff000033", hidden: true });
  });

  it("tell an undo that only changed guides from any other", () => {
    const doc = (guides: unknown, title = "A") =>
      ({ version: 1, pages: [{ id: "p", name: "P", items: [{ kind: "artboard", id: "a", title, x: 0, y: 0, w: 10, h: 10, guides }] }], comments: [] }) as unknown as DesignDoc;
    expect(onlyGuidesChanged(doc([]), doc([{ kind: "grid" }]))).toBe(true);
    expect(onlyGuidesChanged(doc([]), doc([{ kind: "grid" }], "B"))).toBe(false);
    expect(onlyGuidesChanged(doc([]), doc([]))).toBe(false);
  });
});
