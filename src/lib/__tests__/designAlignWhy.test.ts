import { describe, expect, it } from "vitest";
import { alignWhy } from "@/lib/artifacts/design/alignWhy";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const el = (computed: Record<string, string>, parentDisplay = "block", locked = false) => ({ computed, parentDisplay, locked });

describe("why an element can't be aligned from the bar", () => {
  it("lets a positioned element align every way", () => {
    for (const edge of ["left", "hcenter", "right", "top", "vcenter", "bottom"] as const) expect(alignWhy(el({ position: "absolute", translate: "none" }), edge, t, "Align top")).toBeUndefined();
  });

  it("stops a positioned element shifted by translate", () => {
    expect(alignWhy(el({ position: "absolute", translate: "10px" }), "left", t, "Align left")).toBe(t.alignTranslated);
  });

  it("aligns an element in flow only across, and not inside a flex or grid parent", () => {
    expect(alignWhy(el({ position: "static", display: "block" }), "hcenter", t, "Align centers")).toBeUndefined();
    expect(alignWhy(el({ position: "static", display: "block" }), "top", t, "Align top")).toBe("Align top — position it first (absolute or fixed) to align it vertically");
    expect(alignWhy(el({ position: "static", display: "block" }, "flex"), "left", t, "Align left")).toBe(t.alignPlacedByParent);
    expect(alignWhy(el({ position: "static", display: "inline" }), "left", t, "Align left")).toBe(t.alignInline);
  });

  it("names the lock first", () => {
    expect(alignWhy(el({ position: "absolute" }, "block", true), "left", t, "Align left")).toBe(t.lockedUnlockFirst);
  });
});
