import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));

import { VIDEO_TOOLS } from "@/lib/videoTools";
import { applyMotionPreset, MOTION_CATEGORIES, MOTION_PRESET_LIST, MOTION_PRESETS, motionTransform, PUNCH_FRAMES, SHAKE_STEP } from "@/lib/video/motionPresets";
import { emptyTimeline, resolveTransform, validateTimeline, type Clip, type Keyframe, type Timeline } from "@/lib/video/timelineSchema";
import en from "@/locales/en-US";

const COMP = { width: 1080, height: 1920 };
const base = resolveTransform(undefined, 0, COMP);
const keys = (v: unknown) => (v as { keyframes: Keyframe<number>[] }).keyframes;

function withClip(clip: Partial<Clip> & { type: Clip["type"] }): Timeline {
  const tl = emptyTimeline({ ...COMP, fps: 30, durationInFrames: 300 });
  const comp = tl.compositions[0];
  const full = { id: "c1", from: 30, durationInFrames: 90, ...clip } as Clip;
  const kind = clip.type === "audio" ? "audio" : "video";
  const assets = [{ id: "a1", kind: clip.type === "audio" ? ("audio" as const) : ("image" as const), src: "media/a1", name: "a1" }];
  return { ...tl, assets, compositions: [{ ...comp, tracks: [{ id: "t1", name: "V1", kind, clips: [full] }] }] };
}
const image = () => withClip({ type: "image", assetId: "a1" } as Partial<Clip> & { type: "image" });

describe("camera move presets", () => {
  it("give the same keyframes for the same input", () => {
    for (const p of MOTION_PRESETS) expect(motionTransform(p, base, 90, COMP)).toEqual(motionTransform(p, base, 90, COMP));
  });

  it("move as the cards the user approved", () => {
    expect(keys(motionTransform("push-in", base, 90, COMP).scale)).toEqual([{ frame: 0, value: 1, easing: "ease-in-out" }, { frame: 89, value: 1.08 }]);
    expect(keys(motionTransform("pull-out", base, 90, COMP).scale).map((k) => k.value)).toEqual([1.08, 1]);
    const pan = motionTransform("pan-right", base, 90, COMP);
    expect(pan.scale).toBe(1.12);
    expect(keys(pan.x).map((k) => k.value)).toEqual([540 + 43.2, 540 - 43.2]);
    expect(keys(motionTransform("pan-left", base, 90, COMP).x).map((k) => k.value)).toEqual([540 - 43.2, 540 + 43.2]);
    expect(keys(motionTransform("tilt-up", base, 90, COMP).y).map((k) => k.value)).toEqual([960 - 76.8, 960 + 76.8]);
    const kb = motionTransform("ken-burns", base, 90, COMP);
    expect(keys(kb.scale).map((k) => k.value)).toEqual([1, 1.15]);
    expect(keys(kb.x).map((k) => k.value)).toEqual([540, 540 - 32.4]);
    expect(keys(kb.y).map((k) => k.value)).toEqual([960, 960 - 38.4]);
  });

  it("shake every two frames inside 2 % of the picture, from a fixed seed, still before and after", () => {
    const s = motionTransform("shake", base, 90, COMP);
    expect(s.scale).toBe(1.04);
    const xs = keys(s.x);
    expect(xs.map((k) => k.frame)).toEqual([...Array.from({ length: 45 }, (_, i) => i * SHAKE_STEP), 89]);
    expect([xs[0].value, xs.at(-1)!.value]).toEqual([540, 540]);
    for (const k of xs) expect(Math.abs(k.value - 540)).toBeLessThanOrEqual(0.02 * 1080);
    for (const k of keys(s.y)) expect(Math.abs(k.value - 960)).toBeLessThanOrEqual(0.02 * 1920);
    expect(new Set(xs.map((k) => k.value)).size).toBeGreaterThan(30);
  });

  it("shake 2 s from where it is put unless told, so a long clip doesn't get thousands of keyframes", () => {
    const tl = withClip({ type: "image", assetId: "a1", durationInFrames: 9000 } as Partial<Clip> & { type: "image" });
    const r = applyMotionPreset(tl, "Main", { clip_id: "c1", preset: "shake", frame: 300 });
    const xs = keys(r.timeline.compositions[0].tracks[0].clips[0].transform!.x);
    expect([xs[0].frame, xs.at(-1)!.frame]).toEqual([300, 360]);
    expect(xs.length).toBe(31);
    expect(r.message).toMatch(/shaking from clip frame 300 to 360/);
    const longer = applyMotionPreset(tl, "Main", { clip_id: "c1", preset: "shake", seconds: 5 });
    expect(keys(longer.timeline.compositions[0].tracks[0].clips[0].transform!.x).at(-1)!.frame).toBe(150);
    expect(() => applyMotionPreset(tl, "Main", { clip_id: "c1", preset: "shake", seconds: 60 })).toThrow(/at most 10/);
  });

  it("punch zoom lands in four frames where asked, and stays inside the clip", () => {
    expect(keys(motionTransform("punch-zoom", base, 90, COMP, { at: 20 }).scale)).toEqual([{ frame: 20, value: 1, easing: "ease-out" }, { frame: 20 + PUNCH_FRAMES, value: 1.25 }]);
    expect(keys(motionTransform("punch-zoom", base, 90, COMP, { at: 88 }).scale).map((k) => k.frame)).toEqual([88, 89]);
  });

  it("start from the clip's own place and size, and scale with amount", () => {
    const moved = { ...base, x: 300, y: 500, scale: 0.5, rotation: 12 };
    const t = motionTransform("push-in", moved, 60, COMP, { amount: 2 });
    expect(t).toMatchObject({ x: 300, y: 500, rotation: 12 });
    expect(keys(t.scale).map((k) => k.value)).toEqual([0.5, 0.58]);
  });

  it("have a name in the Motion tab for every id", () => {
    for (const p of MOTION_PRESETS) expect(en.videoLibrary.motionPresets[p]).toBeTruthy();
  });
});

describe("putting a preset on a clip", () => {
  it("replaces x, y and scale's keyframes and keeps a valid timeline", () => {
    const r = applyMotionPreset(image(), "Main", { clip_id: "c1", preset: "ken-burns" });
    expect(validateTimeline(r.timeline).ok).toBe(true);
    const clip = r.timeline.compositions[0].tracks[0].clips[0];
    expect(clip.transform).toEqual(motionTransform("ken-burns", base, 90, COMP));
  });

  it("refuses audio, 3D scenes, unknown ids and amounts out of range", () => {
    expect(() => applyMotionPreset(withClip({ type: "audio", assetId: "a1" } as Partial<Clip> & { type: "audio" }), "Main", { clip_id: "c1", preset: "shake" })).toThrow(/camera presets go on/);
    expect(() => applyMotionPreset(image(), "Main", { clip_id: "c1", preset: "zoom" })).toThrow(/push-in, pull-out/);
    expect(() => applyMotionPreset(image(), "Main", { clip_id: "c1", preset: "shake", amount: 9 })).toThrow(/at most 3/);
    expect(() => applyMotionPreset(image(), "Main", { clip_id: "c1", preset: "punch-zoom", frame: 90 })).toThrow(/0 to 89/);
  });

  it("is offered to the agent by the keyframe tool with every id", () => {
    const tool = VIDEO_TOOLS.find((t) => t.name === "keyframe")!;
    const props = (tool.inputSchema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.action.enum).toContain("preset");
    expect(props.preset.enum).toEqual([...MOTION_PRESETS]);
  });
});

describe("the 26 camera moves", () => {
  const all = MOTION_PRESET_LIST.map((p) => p.id);

  it("are 26 in 6 categories, each with a name", () => {
    expect(all).toHaveLength(26);
    expect(new Set(all).size).toBe(26);
    for (const c of MOTION_CATEGORIES) {
      expect(MOTION_PRESET_LIST.some((p) => p.category === c)).toBe(true);
      expect(en.videoLibrary.motionCategories[c]).toBeTruthy();
    }
    for (const p of all) expect(en.videoLibrary.motionPresets[p]).toBeTruthy();
  });

  it("give valid, increasing keyframes inside the clip, the same every time, on any clip", () => {
    for (const p of all) {
      for (const fps of [30, 60]) {
        const t = motionTransform(p, base, 90, { ...COMP, fps });
        expect(t).toEqual(motionTransform(p, base, 90, { ...COMP, fps }));
        for (const v of [t.x, t.y, t.scale, t.rotation]) {
          if (typeof v !== "object") continue;
          const frames = v.keyframes.map((k) => k.frame);
          expect(frames.every((f, i) => f >= 0 && f <= 89 && (i === 0 || f > frames[i - 1])), `${p} ${fps}`).toBe(true);
        }
      }
      const r = applyMotionPreset(image(), "Main", { clip_id: "c1", preset: p });
      expect(validateTimeline(r.timeline).ok, p).toBe(true);
    }
  });

  it("keep a long clip's repeating moves to their turning points", () => {
    for (const p of ["drift", "orbit", "sway", "breathe", "handheld"] as const) {
      const t = motionTransform(p, base, 9000, { ...COMP, fps: 30 });
      const counts = [t.x, t.y, t.scale, t.rotation].map((v) => (typeof v === "object" ? v.keyframes.length : 1));
      expect(Math.max(...counts), p).toBeLessThan(460);
    }
  });

  it("zoom to a point without moving it", () => {
    const point = { x: 300, y: 500 };
    const t = motionTransform("zoom-point", base, 90, COMP, { point });
    const end = resolveTransform(t, 89, COMP);
    // The point sits (point - centre) / scale from the clip's centre, both at the start and the end.
    expect((point.x - end.x) / end.scale).toBeCloseTo(point.x - base.x, 3);
    expect((point.y - end.y) / end.scale).toBeCloseTo(point.y - base.y, 3);
    expect(end.scale).toBe(1.5);
  });

  it("enter with a bounce and leave fading", () => {
    expect(keys(motionTransform("slam-in", base, 90, COMP).y)[0]).toEqual({ frame: 0, value: 960 - 1920, easing: "spring" });
    expect(keys(motionTransform("pop-in", base, 90, COMP).scale).map((k) => k.value)).toEqual([0.01, 1]);
    expect(motionTransform("dutch-tilt", base, 90, COMP)).toMatchObject({ rotation: -5, scale: 1.15 });
    const r = applyMotionPreset(image(), "Main", { clip_id: "c1", preset: "zoom-exit" });
    const clip = r.timeline.compositions[0].tracks[0].clips[0];
    expect(clip.opacity).toEqual({ keyframes: [{ frame: 77, value: 1, easing: "ease-in" }, { frame: 89, value: 0 }] });
    expect(keys(clip.transform!.scale).map((k) => k.value)).toEqual([1, 1.4]);
    expect(r.message).toMatch(/and opacity/);
  });

  it("shake harder or softer, and an earthquake mostly up and down", () => {
    const reach = (p: "shake-soft" | "shake" | "shake-hard" | "earthquake", axis: "x" | "y") =>
      Math.max(...keys(motionTransform(p, base, 90, COMP)[axis]).map((k) => Math.abs(k.value - (axis === "x" ? 540 : 960)) / (axis === "x" ? 1080 : 1920)));
    expect(reach("shake-soft", "x")).toBeLessThanOrEqual(0.01);
    expect(reach("shake-hard", "x")).toBeGreaterThan(reach("shake", "x"));
    expect(reach("earthquake", "y")).toBeGreaterThan(reach("earthquake", "x"));
  });
});
