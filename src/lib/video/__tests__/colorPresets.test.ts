import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));

import { cssFilter, TintDefs, Vignette } from "../../../../src-tauri/resources/video-template/nyxs/engine/effects";
import { readFileSync } from "node:fs";
import { tintFilter } from "@/lib/video/tint";
import { VIDEO_TOOLS } from "@/lib/videoTools";
import { applyColorStyle, COLOR_STYLES, colorStyleCss, colorStyleOf, STYLE_EFFECTS, withColorStyle } from "@/lib/video/colorPresets";
import { emptyTimeline, validateTimeline, type Clip, type Effect, type Timeline } from "@/lib/video/timelineSchema";
import en from "@/locales/en-US";

function withClip(type: "image" | "audio", effects?: Effect[]): Timeline {
  const tl = emptyTimeline({ width: 1080, height: 1920, fps: 30, durationInFrames: 300 });
  const clip = { id: "c1", type, assetId: "a1", from: 0, durationInFrames: 60, ...(effects ? { effects } : {}) } as Clip;
  const kind = type === "audio" ? ("audio" as const) : ("video" as const);
  return { ...tl, assets: [{ id: "a1", kind: type, src: "media/a1", name: "a1" }], compositions: [{ ...tl.compositions[0], tracks: [{ id: "t1", name: "V1", kind, clips: [clip] }] }] };
}

describe("colour styles", () => {
  it("look on their cards exactly as the engine draws them", () => {
    for (const s of COLOR_STYLES) {
      const card = colorStyleCss(s);
      expect(card.filter).toBe(cssFilter(STYLE_EFFECTS[s], 0) ?? "none");
      const v = STYLE_EFFECTS[s].find((e) => e.kind === "vignette");
      if (v) expect(renderToStaticMarkup(createElement(Vignette, { amount: v.amount as number }))).toContain(`background:${card.vignette}`);
      else expect(card.vignette).toBe("none");
    }
  });

  it("have the values the user approved", () => {
    expect(colorStyleCss("cinematic").filter).toBe("contrast(1.15) saturate(0.85)");
    expect(colorStyleCss("noir")).toEqual({ filter: "grayscale(1) contrast(1.4) brightness(0.9)", vignette: `radial-gradient(ellipse at center, rgba(0,0,0,0) 48%, rgba(0,0,0,${0.35 + 0.5 * 0.6}) 100%)`, tints: [] });
    expect(STYLE_EFFECTS.original).toEqual([]);
  });

  it("replace only the colour effects, keeping blur, shadow and chroma key", () => {
    const shadow: Effect = { kind: "drop-shadow", x: 0, y: 4, blur: 8, color: "#000" };
    const before: Effect[] = [{ kind: "brightness", amount: 1.4 }, shadow, { kind: "vignette", amount: 0.9 }, { kind: "blur", amount: 2 }];
    expect(withColorStyle(before, "warm")).toEqual([shadow, { kind: "blur", amount: 2 }, ...STYLE_EFFECTS.warm]);
    expect(withColorStyle(before, "original")).toEqual([shadow, { kind: "blur", amount: 2 }]);
    expect(colorStyleOf(withColorStyle(before, "noir"))).toBe("noir");
    expect(colorStyleOf(before)).toBeNull();
  });

  it("go on video and image clips through the same code as the agent's effect tool", () => {
    const r = applyColorStyle(withClip("image"), "Main", { clip_id: "c1", style: "vintage" });
    expect(validateTimeline(r.timeline).ok).toBe(true);
    expect(r.timeline.compositions[0].tracks[0].clips[0].effects).toEqual(STYLE_EFFECTS.vintage);
    expect(() => applyColorStyle(withClip("audio"), "Main", { clip_id: "c1", style: "vintage" })).toThrow(/video and image/);
    expect(() => applyColorStyle(withClip("image"), "Main", { clip_id: "c1", style: "sepia" })).toThrow(/original, vivid/);
    const props = (VIDEO_TOOLS.find((t) => t.name === "effect")!.inputSchema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.action.enum).toContain("style");
    expect(props.style.enum).toEqual([...COLOR_STYLES]);
  });

  it("have a name in the Color tab", () => {
    for (const s of COLOR_STYLES) expect(en.videoLibrary.colorStyles[s]).toBeTruthy();
  });
});

describe("the tint effect", () => {
  it("is the same file in the app and in the runtime the player and render use", () => {
    expect(readFileSync("src/lib/video/tint.ts").equals(readFileSync("src-tauri/resources/video-template/nyxs/engine/tint.ts"))).toBe(true);
  });

  it("names one filter per colour, blend and amount", () => {
    expect(tintFilter("#2E6BD6", "soft-light", 0.6)).toEqual(tintFilter("#2E6BD6", undefined, 0.6));
    expect(tintFilter("#2E6BD6", "soft-light", 0.6).id).not.toBe(tintFilter("#2E6BD6", "soft-light", 0.5).id);
    expect(tintFilter("#2E6BD6", "multiply", 2).amount).toBe(1);
  });

  it("is drawn by the engine as the filter the clip's CSS points to, inside the clip's alpha", () => {
    const effects: Effect[] = STYLE_EFFECTS["teal-orange"];
    const filter = cssFilter(effects, 0)!;
    const svg = renderToStaticMarkup(createElement(TintDefs, { effects, frame: 0 }));
    for (const f of [tintFilter("#0B4F5C", "lighten", 0.7), tintFilter("#FFB070", "darken", 0.6)]) {
      expect(filter).toContain(`url(#${f.id})`);
      expect(svg).toContain(`id="${f.id}"`);
      expect(svg).toContain(`mode="${f.blend}"`);
    }
    expect(svg).toContain('operator="in"');
    expect(colorStyleCss("teal-orange").filter).toBe(filter);
  });

  it("follows its amount's keyframes", () => {
    const e: Effect = { kind: "tint", color: "#FF7A3D", amount: { keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] } };
    expect(cssFilter([e], 5)).toBe(`url(#${tintFilter("#FF7A3D", undefined, 0.5).id})`);
  });

  it("validates, and the four new styles use it", () => {
    const ok = applyColorStyle(withClip("image"), "Main", { clip_id: "c1", style: "night" });
    expect(validateTimeline(ok.timeline).ok).toBe(true);
    expect(ok.timeline.compositions[0].tracks[0].clips[0].effects?.[0]).toEqual({ kind: "tint", color: "#1A2B6B", blend: "multiply", amount: 0.55 });
    for (const s of ["cold", "teal-orange", "sunset", "night"] as const) expect(STYLE_EFFECTS[s].some((e) => e.kind === "tint")).toBe(true);
    const bad = withClip("image", [{ kind: "tint", color: "#fff", amount: 0.5, blend: "dissolve" as never }]);
    expect(validateTimeline(bad).ok).toBe(false);
    expect(withColorStyle(STYLE_EFFECTS.cold, "warm")).toEqual(STYLE_EFFECTS.warm);
  });
});

