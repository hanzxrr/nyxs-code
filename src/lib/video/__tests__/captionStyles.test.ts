import { describe, expect, it } from "vitest";
import { GOOGLE_FONTS } from "@/components/video/inspector/fonts";
import { CAPTION_STYLES, captionCardLook, captionCardPosition, captionStyleById, captionStyleFields, withCaptionStyle } from "@/lib/video/captionStyles";
import { emptyTimeline, validateTimeline, type CaptionsClip } from "@/lib/video/timelineSchema";

const comp = { width: 1920, height: 1080 };

const captionsClip = (): CaptionsClip => ({
  id: "captions-1",
  type: "captions",
  from: 30,
  durationInFrames: 300,
  captions: [{ text: " Hola", startMs: 0, endMs: 400 }],
  style: { fontFamily: "Inter", fontSize: 62, fontWeight: 800, color: "#fff", align: "center" },
  mode: "line",
});

describe("the caption styles", () => {
  it("are twelve, each with its own id", () => {
    expect(CAPTION_STYLES).toHaveLength(12);
    expect(new Set(CAPTION_STYLES.map((s) => s.id)).size).toBe(12);
  });

  it("only use Google fonts that the app loads", () => {
    const known = new Set(GOOGLE_FONTS.map((f) => f.family));
    for (const s of CAPTION_STYLES) expect(known.has(s.font), `${s.id} uses ${s.font}`).toBe(true);
  });

  it("keep the app's corner rule", () => {
    for (const s of CAPTION_STYLES) if (s.radius !== undefined) expect(s.radius).toBeLessThanOrEqual(8);
  });

  it("sit between the top and the bottom of the frame", () => {
    for (const s of CAPTION_STYLES) {
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(1);
    }
  });

  it("finds a style by id, and nothing for an unknown one", () => {
    expect(captionStyleById("karaoke")?.mode).toBe("karaoke");
    expect(captionStyleById("nope")).toBeUndefined();
  });
});

describe("captionStyleFields", () => {
  it("scales the font with the composition's short side", () => {
    const def = captionStyleById("classic")!;
    expect(captionStyleFields(def, { width: 1920, height: 1080 }).style.fontSize).toBe(Math.round(1080 * 0.058));
    expect(captionStyleFields(def, { width: 1080, height: 1920 }).style.fontSize).toBe(Math.round(1080 * 0.058));
    expect(captionStyleFields(def, { width: 720, height: 1280 }).style.fontSize).toBe(Math.round(720 * 0.058));
  });

  it("puts the block at the style's height, centered", () => {
    const def = captionStyleById("shorts")!;
    const t = captionStyleFields(def, comp).transform;
    expect([t.x, t.y]).toEqual([960, Math.round(1080 * 0.6)]);
  });

  it("carries the mode, the words per page and the animation", () => {
    const shorts = captionStyleFields(captionStyleById("shorts")!, comp);
    expect(shorts.mode).toBe("line");
    expect(shorts.maxWords).toBe(2);
    expect(shorts.animation).toBe("pop");
    expect(shorts.uppercase).toBe(true);
    const karaoke = captionStyleFields(captionStyleById("karaoke")!, comp);
    expect([karaoke.mode, karaoke.highlightColor]).toEqual(["karaoke", "#FFD60A"]);
  });

  it("gives boxed styles a padding and a background, and no box to the rest", () => {
    const box = captionStyleFields(captionStyleById("box")!, comp);
    expect(box.style.background).toBe("rgba(0,0,0,0.62)");
    expect(box.style.padding).toBeGreaterThan(0);
    expect(box.style.radius).toBe(8);
    expect(captionStyleFields(captionStyleById("classic")!, comp).style.background).toBeUndefined();
  });
});

describe("withCaptionStyle", () => {
  it("changes the look and keeps the id, the timing and the words", () => {
    const before = captionsClip();
    const after = withCaptionStyle(before, captionStyleById("podcast")!, comp);
    expect(after.id).toBe(before.id);
    expect([after.from, after.durationInFrames]).toEqual([30, 300]);
    expect(after.captions).toBe(before.captions);
    expect(after.style.background).toBe("#7C3AED");
    expect(after.mode).toBe("line");
  });

  it("drops what the new style doesn't use", () => {
    const before = { ...captionsClip(), mode: "karaoke" as const, highlightColor: "#FFD60A", maxWords: 3, uppercase: true, animation: "bounce" as const };
    const after = withCaptionStyle(before, captionStyleById("classic")!, comp);
    expect(after.highlightColor).toBeUndefined();
    expect(after.maxWords).toBeUndefined();
    expect(after.uppercase).toBeUndefined();
    expect(after.animation).toBe("none");
  });

  it("produces clips the schema accepts", () => {
    const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
    tl.compositions[0].tracks[0].clips.push(withCaptionStyle(captionsClip(), captionStyleById("neon")!, comp));
    expect(validateTimeline(tl).ok).toBe(true);
  });
});

describe("the card look", () => {
  it("scales the sample with the style and keeps its colours and corners", () => {
    const look = captionCardLook(captionStyleById("box")!);
    expect(look.background).toBe("rgba(0,0,0,0.62)");
    expect(Number.parseInt(String(look.borderRadius), 10)).toBeLessThanOrEqual(4);
    const neon = captionCardLook(captionStyleById("neon")!);
    expect(neon.color).toBe("#FF3FA4");
    expect(neon.textTransform).toBe("uppercase");
  });

  it("places the sample by the style's height", () => {
    expect(captionCardPosition(captionStyleById("minimal")!)).toBe("low");
    expect(captionCardPosition(captionStyleById("neon")!)).toBe("mid");
    expect(captionCardPosition(captionStyleById("classic")!)).toBe("base");
  });
});
