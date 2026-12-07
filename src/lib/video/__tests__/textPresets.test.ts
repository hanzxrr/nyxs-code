import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/lib/ipc", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => `asset://${p}` }));

import { VIDEO_TOOLS } from "@/lib/videoTools";
import { addClip } from "@/lib/video/agentEdits";
import { libraryListing } from "@/lib/video/libraryTool";
import { BOX_DEFAULT_BACKGROUND, DEFAULT_TEXT_GRADIENT, parseTextGradient, TEMPLATE_FONTS, TEXT_CATEGORIES, TEXT_TEMPLATE_LIST, TEXT_TEMPLATES, templateClipInput, textGradientCss, textTemplateClip } from "@/lib/video/textPresets";
import { boxLook, countdownText, countText, fxLayer } from "@/lib/video/textLook";
import { readFileSync } from "node:fs";
import { emptyTimeline, validateTimeline, type TextClip } from "@/lib/video/timelineSchema";
import { GOOGLE_FONTS } from "@/components/video/inspector/fonts";
import { LIBRARY_TABS } from "@/components/video/library/libraryTab";
import en from "@/locales/en-US";
import es from "@/locales/es-ES";

const VERTICAL = { width: 1080, height: 1920, fps: 30 };

describe("text templates", () => {
  it("make the same clip for the same input, and a valid one on every format", () => {
    for (const t of TEXT_TEMPLATES) {
      expect(textTemplateClip(t, VERTICAL, { id: "x" })).toEqual(textTemplateClip(t, VERTICAL, { id: "x" }));
      for (const size of [VERTICAL, { width: 1920, height: 1080, fps: 30 }, { width: 1080, height: 1080, fps: 60 }]) {
        const tl = emptyTimeline({ ...size, durationInFrames: 600 });
        const r = addClip(tl, "Main", { clip: templateClipInput(t, size, { text: "Hola" }, 0) }, 0);
        expect(validateTimeline(r.timeline).ok).toBe(true);
      }
    }
  });

  it("only use fonts the inspector offers from Google Fonts, which player and render load alike", () => {
    const google = new Set(GOOGLE_FONTS.map((f) => f.family));
    for (const f of TEMPLATE_FONTS) expect(google.has(f)).toBe(true);
    for (const t of TEXT_TEMPLATES) expect(TEMPLATE_FONTS).toContain(textTemplateClip(t, VERTICAL).style.fontFamily);
  });

  it("have the sizes, colours and animations the user approved", () => {
    const title = textTemplateClip("big-title", VERTICAL);
    expect(title.style).toMatchObject({ fontFamily: "Inter", fontWeight: 900, fontSize: 119, color: "#ffffff", align: "center", shadow: "0 15px 60px rgba(0,0,0,0.5)" });
    expect(title.animation).toEqual({ in: { kind: "scale", durationInFrames: 12 }, out: { kind: "fade", durationInFrames: 8 } });
    expect(title.durationInFrames).toBe(90);
    expect(textTemplateClip("lower-third", VERTICAL).style).toMatchObject({ fontSize: 49, fontWeight: 600, background: "rgba(0,0,0,0.6)", radius: 8, align: "left" });
    expect(textTemplateClip("typewriter", VERTICAL).animation?.in).toEqual({ kind: "typewriter", durationInFrames: 24 });
    expect(textTemplateClip("word-by-word", VERTICAL).style).toMatchObject({ color: "#FFD60A", stroke: "#000000", fontWeight: 800 });
    expect(textTemplateClip("quote", VERTICAL).style.fontFamily).toBe("Playfair Display");
    expect(textTemplateClip("tag", VERTICAL, { text: "nuevo" }).text).toBe("NUEVO");
    expect(textTemplateClip("big-number", VERTICAL).style).toMatchObject({ fontSize: 173, color: "#22c55e" });
    expect(textTemplateClip("call-to-action", VERTICAL).style.background).toBe("#ff0033");
    expect(textTemplateClip("big-title", { ...VERTICAL, fps: 60 }).animation?.in?.durationInFrames).toBe(24);
  });

  it("let the agent's own fields win over the template's", () => {
    const input = templateClipInput("big-title", VERTICAL, { text: "Hi", from: 30, durationInFrames: 45, style: { color: "#ff0000" } }, 0) as Partial<TextClip>;
    expect(input).toMatchObject({ text: "Hi", from: 30, durationInFrames: 45 });
    expect(input.style).toMatchObject({ color: "#ff0000", fontWeight: 900, fontFamily: "Inter" });
    expect(input.id).toBeUndefined();
  });

  it("have a name and a sample in the Text tab", () => {
    for (const t of TEXT_TEMPLATES) {
      expect(en.videoLibrary.textTemplates[t]).toBeTruthy();
      expect(es.videoLibrary.textSamples[t]).toBeTruthy();
    }
  });
});

describe("the agent's library tool", () => {
  it("is offered with add_clip's templates and set_view's media tabs", () => {
    const props = (name: string) => (VIDEO_TOOLS.find((t) => t.name === name)!.inputSchema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props("add_clip").template.enum).toEqual([...TEXT_TEMPLATES]);
    expect(props("set_view").media_tab.enum).toEqual([...LIBRARY_TABS]);
    expect(VIDEO_TOOLS.find((t) => t.name === "library")?.readOnly).toBe(true);
  });

  it("lists every section with the tool for each, and finds by id or by name in the user's language", async () => {
    invoke.mockResolvedValue({ dir: "C:/lib", takes: [{ id: "t1", kind: "thunder", prompt: "", file: "thunder/thunder-1.mp3", secs: 3.2, made: 1 }], missing: [] });
    const all = await libraryListing({}, "es-ES");
    for (const tool of ["sfx {kind, frame}", "music {mood}", 'keyframe {action: "preset", preset}', "set_transition", "add_clip {template"]) expect(all).toContain(tool);
    expect(all).toMatch(/thunder,|thunder$|thunder /);
    expect(all).toMatch(/rain \(loop\) \(not recorded yet/);
    const found = await libraryListing({ query: "trueno" }, "es-ES");
    expect(found).toContain("thunder");
    expect(found).not.toContain("rain");
    // "cita" names two templates and the whole "Citas y listas" category.
    expect(await libraryListing({ section: "text", query: "cita" }, "es-ES")).toBe("Text templates, put with add_clip {template, clip: {text}}, by category:\n  quotes (Quotes & lists): quote, big-quote, list-3, before-after, arrow-text");
    expect(await libraryListing({ section: "text", category: "numbers" }, "es-ES")).toContain("big-number, count-up, countdown, price-tag");
    await expect(libraryListing({ section: "colors" }, "es-ES")).rejects.toThrow(/section must be one of/);
  });
});

describe("the 30 text templates", () => {
  it("are 30 in 6 categories, each with a name and a sample in every language", () => {
    expect(TEXT_TEMPLATES).toHaveLength(30);
    expect(new Set(TEXT_TEMPLATES).size).toBe(30);
    for (const c of TEXT_CATEGORIES) {
      expect(TEXT_TEMPLATE_LIST.some((t) => t.category === c)).toBe(true);
      expect(en.videoLibrary.textCategories[c]).toBeTruthy();
    }
    for (const t of TEXT_TEMPLATES) {
      expect(en.videoLibrary.textTemplates[t]).toBeTruthy();
      expect(es.videoLibrary.textSamples[t]).toBeTruthy();
    }
  });

  it("use the engine's new effects and boxes where the list said", () => {
    expect(textTemplateClip("underline-title", VERTICAL).animation?.in?.kind).toBe("underline");
    expect(textTemplateClip("highlight", VERTICAL).animation?.in?.kind).toBe("highlight");
    expect(textTemplateClip("count-up", VERTICAL).animation?.in).toEqual({ kind: "count", durationInFrames: 36 });
    expect(textTemplateClip("countdown", VERTICAL)).toMatchObject({ durationInFrames: 120, animation: { in: { kind: "countdown", durationInFrames: 90 } } });
    expect(textTemplateClip("spoiler", VERTICAL).animation?.in?.kind).toBe("spoiler");
    expect(textTemplateClip("gradient-title", VERTICAL).style.gradient).toBe("linear-gradient(90deg, #FF6A00, #EE0979)");
    expect(textTemplateClip("ribbon-title", VERTICAL).style).toMatchObject({ box: "ribbon", background: "#E63946" });
    expect(textTemplateClip("speech-bubble", VERTICAL).style.box).toBe("bubble");
    expect(textTemplateClip("price-tag", VERTICAL).transform?.rotation).toBe(-4);
    expect(textTemplateClip("type-erase", VERTICAL).animation?.out).toEqual({ kind: "typewriter", durationInFrames: 18 });
    expect(textTemplateClip("name-role", VERTICAL).text).toBe("Ana López\nProduct designer");
  });

  it("refuse a box the engine doesn't draw", () => {
    const tl = emptyTimeline({ ...VERTICAL, durationInFrames: 600 });
    const clip = { ...textTemplateClip("speech-bubble", VERTICAL), style: { ...textTemplateClip("speech-bubble", VERTICAL).style, box: "cloud" } };
    const r = addClip(tl, "Main", { clip: { ...clip, id: undefined } }, 0);
    expect(validateTimeline(r.timeline).ok).toBe(false);
  });
});

describe("the text effects' look", () => {
  it("is the same file in the app and in the runtime the player and render use", () => {
    expect(readFileSync("src/lib/video/textLook.ts").equals(readFileSync("src-tauri/resources/video-template/nyxs/engine/textLook.ts"))).toBe(true);
  });

  it("counts a number up keeping its decimals and separator, and down to zero", () => {
    expect(countText("+250 %", 0)).toBe("+0 %");
    expect(countText("+250 %", 0.5)).toBe("+125 %");
    expect(countText("+250 %", 1)).toBe("+250 %");
    expect(countText("19,99 €", 0.5)).toBe("9,99 €");
    expect(countText("no number", 0.5)).toBe("no number");
    expect([0, 0.2, 0.5, 0.8, 1].map((p) => countdownText("3", p))).toEqual(["3", "3", "2", "1", "0"]);
  });

  it("draws the underline, marker and spoiler as the effect goes", () => {
    expect(fxLayer("underline", 0.5, { text: "#fff" })?.css.width).toBe("50.000%");
    expect(fxLayer("highlight", 1, { text: "#111", marker: "#FFE14D" })).toMatchObject({ behind: true, css: { background: "#FFE14D" } });
    expect(fxLayer("spoiler", 0, { text: "#fff" })?.css.clipPath).toBe("inset(0 0 0 0.000%)");
    expect(fxLayer("spoiler", 1, { text: "#fff" })?.css.clipPath).toBe("inset(0 0 0 100.000%)");
    expect(boxLook("bubble", "#fff").tail?.background).toBe("#fff");
    expect(boxLook(undefined, "#fff")).toEqual({ box: {}, tail: null });
  });
});

describe("the inspector's gradient and box fields", () => {
  it("read every template's gradient back into its two stops and angle, and write it out the same", () => {
    for (const t of TEXT_TEMPLATES) {
      const { gradient } = textTemplateClip(t, VERTICAL).style;
      if (!gradient) continue;
      const parsed = parseTextGradient(gradient);
      expect(parsed).not.toBeNull();
      expect(textGradientCss(parsed!)).toBe(gradient);
    }
    expect(parseTextGradient("linear-gradient(90deg, #FF6A00, #EE0979)")).toEqual({ angle: 90, from: "#FF6A00", to: "#EE0979" });
    expect(parseTextGradient("linear-gradient(-45deg, red, rgba(0,0,0,.5))")).toEqual({ angle: -45, from: "red", to: "rgba(0,0,0,.5)" });
    expect(textGradientCss({ ...DEFAULT_TEXT_GRADIENT, angle: 180 })).toBe("linear-gradient(180deg, #FF6A00, #EE0979)");
  });

  it("leave a gradient it can't split alone (radial, three stops)", () => {
    expect(parseTextGradient(undefined)).toBeNull();
    expect(parseTextGradient("radial-gradient(#fff, #000)")).toBeNull();
    expect(parseTextGradient("linear-gradient(90deg, #f00, #0f0, #00f)")).toBeNull();
  });

  it("paint a box when the text has no background, so choosing one shows something", () => {
    expect(BOX_DEFAULT_BACKGROUND).toEqual({ ribbon: "#E63946", bubble: "#ffffff" });
    expect(boxLook("ribbon", BOX_DEFAULT_BACKGROUND.ribbon).box.clipPath).toContain("polygon");
    expect(boxLook("bubble", BOX_DEFAULT_BACKGROUND.bubble).tail?.background).toBe("#ffffff");
  });
});

