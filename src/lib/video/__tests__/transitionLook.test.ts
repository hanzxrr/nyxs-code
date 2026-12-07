import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));

import { VIDEO_TOOLS } from "@/lib/videoTools";
import { emptyTimeline, TRANSITION_KINDS, validateTimeline, type Clip, type Timeline } from "@/lib/video/timelineSchema";
import { setTransition } from "@/lib/video/agentEdits";
import { glitchRandom, LOOK_KINDS, transitionLook, type LookKind } from "@/lib/video/transitionLook";
import en from "@/locales/en-US";

const KINDS = TRANSITION_KINDS.filter((k) => k !== "none") as LookKind[];

describe("the transitions' look", () => {
  it("is the same file in the app and in the runtime the player and render use", () => {
    const app = readFileSync("src/lib/video/transitionLook.ts");
    const runtime = readFileSync("src-tauri/resources/video-template/nyxs/engine/transitionLook.ts");
    expect(app.equals(runtime)).toBe(true);
  });

  it("covers every transition but none, and the engine draws the six newer ones with it", () => {
    expect([...LOOK_KINDS].sort()).toEqual(["blur", "dip-black", "dip-white", "glitch", "spin", "zoom"]);
    for (const k of KINDS) expect(() => transitionLook(k, "entering", 0.5, 7, 1080)).not.toThrow();
  });

  it("leaves both clips as they are before and after", () => {
    for (const k of LOOK_KINDS) {
      const after = transitionLook(k, "entering", 1, 15, 1080);
      expect(after.opacity ?? 1).toBe(1);
      expect(after.overlay?.opacity ?? 0).toBe(0);
      expect(after.clipPath).toBeUndefined();
      const before = transitionLook(k, "exiting", 0, 0, 1080);
      expect(before.opacity ?? 1).toBe(1);
      expect(before.clipPath).toBeUndefined();
    }
    expect(transitionLook("zoom", "entering", 1, 15, 1080).transform).toBe("scale(1)");
    expect(transitionLook("spin", "entering", 1, 15, 1080)).toEqual({ transform: "rotate(0.000deg) scale(1)", filter: "blur(0.000px)", opacity: 1 });
    expect(transitionLook("blur", "exiting", 0, 0, 1080).filter).toBe("blur(0.000px)");
  });

  it("moves with the values of the approved cards, scaled to the picture", () => {
    expect(transitionLook("zoom", "exiting", 1, 15, 99)).toEqual({ transform: "scale(1.6)", opacity: 0 });
    expect(transitionLook("zoom", "entering", 0, 0, 99)).toEqual({ transform: "scale(0.85)", opacity: 0 });
    expect(transitionLook("spin", "exiting", 1, 15, 99).transform).toBe("rotate(120.000deg) scale(1.3)");
    expect(transitionLook("blur", "exiting", 1, 15, 99).filter).toBe("blur(14.000px)");
    expect(transitionLook("blur", "exiting", 1, 15, 990).filter).toBe("blur(140.000px)");
    expect(transitionLook("dip-white", "entering", 0.5, 7, 1080).overlay).toEqual({ background: "#fff", opacity: 1 });
    expect(transitionLook("dip-black", "entering", 0.25, 4, 1080)).toEqual({ opacity: 0, overlay: { background: "#000", opacity: 0.5 } });
  });

  it("glitches by the frame alone: the same frame, the same picture", () => {
    for (let f = 0; f <= 15; f++) {
      expect(transitionLook("glitch", "entering", 0.6, f, 1080)).toEqual(transitionLook("glitch", "entering", 0.6, f, 1080));
      expect(glitchRandom(f, 1)).toBeGreaterThanOrEqual(0);
      expect(glitchRandom(f, 1)).toBeLessThan(1);
    }
    const shifts = new Set(Array.from({ length: 16 }, (_, f) => transitionLook("glitch", "exiting", 0.3, f, 1080).transform));
    expect(shifts.size).toBeGreaterThan(8);
    const mid = transitionLook("glitch", "exiting", 0.3, 5, 1080);
    expect(mid.clipPath).toMatch(/^inset\(\d+% 0 [\d.]+% 0\)$/);
    expect(transitionLook("glitch", "entering", 0.3, 5, 1080).opacity).toBe(0);
  });
});

describe("setting a transition", () => {
  const timeline = (): Timeline => {
    const tl = emptyTimeline({ width: 1080, height: 1920, fps: 30, durationInFrames: 300 });
    const shape = (id: string, from: number) => ({ id, type: "shape", shape: "rect", fill: "#fff", width: 100, height: 100, from, durationInFrames: 60 }) as Clip;
    return { ...tl, compositions: [{ ...tl.compositions[0], tracks: [{ id: "t1", name: "V1", kind: "video", clips: [shape("a", 0), shape("b", 60)] }] }] };
  };

  it("takes every new kind and keeps the timeline valid", () => {
    for (const kind of LOOK_KINDS) {
      const r = setTransition(timeline(), "Main", { clip_id: "b", kind });
      expect(validateTimeline(r.timeline).ok).toBe(true);
      expect(r.timeline.compositions[0].tracks[0].clips[1].transitionIn).toEqual({ kind, durationInFrames: 15 });
    }
  });

  it("is offered to the agent with all the kinds, and every card has a name", () => {
    const tool = VIDEO_TOOLS.find((t) => t.name === "set_transition")!;
    const props = (tool.inputSchema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.kind.enum).toEqual([...TRANSITION_KINDS]);
    const t = en.videoPanel.transitions as Record<string, string>;
    for (const k of KINDS) expect(t[k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())]).toBeTruthy();
  });
});
