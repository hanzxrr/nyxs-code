import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// A scene inside `<Sequence from={100}>`, as a short made of several places: its world (and its camera,
// from useCurrentFrame) is at its own frame, the whole composition 100 frames further on.
const at = vi.hoisted(() => ({ sequenceFrom: 100, world: 0 }));
vi.mock("remotion", () => ({
  random: () => 0.5,
  Internals: { useTimelinePosition: () => at.sequenceFrom + at.world },
}));

const KIT = "../../../../src-tauri/resources/video-template/nyxs/kit3d";
const { AUDIT_MARK, noteFigure, useFigureFrames } = await import(/* @vite-ignore */ `${KIT}/audit.ts`);
const THREE = await import("three");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a figure in a scene that doesn't start at 0", () => {
  it("is drawn at its scene's frame in a check, as in a render, and noted at the video's", () => {
    at.world = 23;
    vi.stubEnv("NYXS_AUDIT", "1");
    // Frame 123 of the video is frame 23 of the scene: the figure walks its path as at 23, where the camera is.
    expect(useFigureFrames(at.world)).toEqual({ frame: 23, at: 123 });
    vi.stubEnv("NYXS_AUDIT", "");
    expect(useFigureFrames(at.world)).toEqual({ frame: 23, at: null });
  });

  it("is noted at the video's frame, with its scene starting where the Sequence does", () => {
    at.world = 56;
    vi.stubEnv("NYXS_AUDIT", "1");
    const { frame, at: composition } = useFigureFrames(at.world);
    const camera = new THREE.PerspectiveCamera(40, 9 / 16, 0.1, 100);
    camera.position.set(0, 1.6, 5);
    camera.lookAt(0, 1.4, 0);
    const head = [-0.1, 0.1].flatMap((x) => [1.5, 1.75].map((y) => new THREE.Vector3(x, y, 0)));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    noteFigure({ at: composition, frame, id: "a.1", camera, head, hands: [], foot: new THREE.Vector3(), distance: 5, legs: [0, 0], sit: 0, turn: 0 });
    const text = String(log.mock.calls[0][0]);
    const note = JSON.parse(text.slice(text.indexOf(AUDIT_MARK) + AUDIT_MARK.length));
    expect(note.f).toBe(156);
    expect(note.s).toBe(100);
  });

  it("takes the frame it is drawn at only from its world, it and what it wears", () => {
    // The check drew people at the video's frame and the camera at the scene's: people out of place.
    for (const file of ["Figure.tsx", "figurewear.tsx"]) {
      const code = fs.readFileSync(path.join(__dirname, KIT, file), "utf8");
      expect(code, file).not.toMatch(/useCompositionFrame\(\)/);
      expect(code, file).toMatch(/useFigureFrames\(/);
    }
  });
});
