// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyAppearance, DEFAULT_APPEARANCE, MONO_STACK, SERIF_STACK } from "@/lib/appearance";

const replyFont = () => document.documentElement.style.getPropertyValue("--reply-font");

describe("the response font", () => {
  it("sets the replies' font, and leaves the interface's when it is the default", () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, responseFont: "serif" });
    expect(replyFont()).toBe(SERIF_STACK);
    applyAppearance({ ...DEFAULT_APPEARANCE, responseFont: "mono" });
    expect(replyFont()).toBe(MONO_STACK);
    applyAppearance({ ...DEFAULT_APPEARANCE });
    expect(replyFont()).toBe("");
  });
});
