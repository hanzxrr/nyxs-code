import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  captionBox,
  captionPages,
  characterFindings,
  editFindings,
  framesToSee,
  mergePlan,
  pictureFindings,
  spans,
  withoutCuts,
} from "../../../../src-tauri/resources/video-template/nyxs/lib/audit.mjs";
import { frameFolder, framePath, frameWidth, keepFrame, missingFrames, runsOf } from "../../../../src-tauri/resources/video-template/nyxs/lib/frameCache.mjs";

type Finding = { code: string; severity: string; from: number; to: number; what: string; more?: number };
type Note = Record<string, unknown>;

/** A character in the middle of the picture, standing still. */
const note = (f: number, over: Note = {}): Note => ({
  f, s: 0, id: "a.1", head: [0.4, 0.3, 0.6, 0.5], hands: [[0.35, 0.7, 0.02, 1], [0.65, 0.7, 0.02, 1]], body: [-60, 200, 60, 200],
  foot: [0.5, 0.9], size: 0.6, d: 4, at: [0, 0, 0], legs: [0, 0], sit: 0, turn: 0, ...over,
});
const shot = (n: number, over: (f: number) => Note = () => ({})) => Array.from({ length: n }, (_, f) => note(f, over(f)));
const codes = (notes: Note[], opts = {}) => (characterFindings(notes, opts) as Finding[]).map((x) => `${x.code} ${x.from}-${x.to}`);

describe("faults of characters", () => {
  it("finds nothing in someone who stands in the middle", () => {
    expect(codes(shot(40))).toEqual([]);
  });

  it("finds heads and hands cut by the sides, when they last", () => {
    expect(codes(shot(10, () => ({ head: [-0.08, 0.3, 0.12, 0.5] })))).toEqual(["head-cut 0-9"]);
    expect(codes(shot(10, () => ({ hands: [[0.01, 0.6, 0.03, 1], [0.6, 0.6, 0.03, 1]] })))).toEqual(["hand-cut 0-9"]);
    // Two frames, or a hand hidden behind the body, aren't seen.
    expect(codes(shot(2, () => ({ hands: [[0.01, 0.6, 0.03, 1], [0.6, 0.6, 0.03, 1]] })))).toEqual([]);
    expect(codes(shot(10, () => ({ hands: [[0.01, 0.6, 0.03, 0], [0.6, 0.6, 0.03, 1]] })))).toEqual([]);
  });

  it("leaves extras alone: only the biggest heads count", () => {
    const people = shot(10).flatMap((n) => [n, note(n.f as number, { id: "b.2", d: 9, head: [-0.05, 0.4, 0.05, 0.5] })]);
    expect(codes(people)).toEqual([]);
  });

  it("finds a caption over a face", () => {
    const captions = [{ text: "two words", from: 3, to: 6, box: [0.3, 0.45, 0.7, 0.55] }];
    expect(codes(shot(10), { captions })).toEqual(["caption-over-face 3-5"]);
  });

  it("finds an arm that jumps, and lets a run swing", () => {
    expect(codes(shot(10, (f) => ({ body: f < 5 ? [-60, 200, 60, 200] : [-60, 200, 60, -200] })))).toEqual(["arm-jump 5-5"]);
    expect(codes(shot(20, (f) => ({ body: [-60, 200, Math.round(200 * Math.sin(f)), 100] })))).toEqual([]);
  });

  it("finds feet that slide, and lets walkers, jumpers and passengers move", () => {
    const moving = (over: Note = {}) => codes(shot(10, (f) => ({ at: [f * 0.03, 0, 0], ...over })));
    expect(moving()).toEqual(["feet-slide 1-9"]);
    expect(codes(shot(10, (f) => ({ at: [f * 0.03, 0, 0], legs: [f * 4, -f * 4] })))).toEqual([]);
    expect(moving({ sit: 0.5 })).toEqual([]);
    expect(codes(shot(10, (f) => ({ at: [f * 0.03, f * 0.05, 0] })))).toEqual([]);
  });

  it("finds who appears or vanishes in view, but not at a cut or when swapped in place", () => {
    const other = (f: number, over: Note = {}) => note(f, { id: "b.2", head: [0.1, 0.4, 0.2, 0.5], ...over });
    expect(codes([...shot(20), ...Array.from({ length: 10 }, (_, i) => other(i + 5))])).toEqual(["appears 5-5", "vanishes 14-14"]);
    // Another world is another shot.
    expect(codes([...shot(10), ...Array.from({ length: 10 }, (_, i) => note(i + 10, { id: "b.2", s: 10 }))])).toEqual([]);
    // The same place: the same person in other clothes.
    expect(codes([...shot(10), ...Array.from({ length: 10 }, (_, i) => note(i + 10, { id: "c.3" })), ...Array.from({ length: 20 }, (_, i) => other(i))])).toEqual([]);
    const cut = [{ code: "cut-inside", from: 5, to: 5 }, { code: "appears", from: 5, to: 5 }, { code: "vanishes", from: 4, to: 4 }, { code: "appears", from: 9, to: 9 }];
    expect(withoutCuts(cut).map((x: Finding) => `${x.code} ${x.from}`)).toEqual(["cut-inside 5", "appears 9"]);
  });

  it("tells the same fault of several at once as one", () => {
    const many = [0, 1, 2].flatMap((k) => shot(10, (f) => ({ id: `r.${k}`, at: [k * 2 + f * 0.03, 0, 0] })));
    expect((characterFindings(many) as Finding[]).map((x) => [x.code, x.more])).toEqual([["feet-slide", 2]]);
  });

  it("counts a frame drawn twice once, and notes in any order", () => {
    const n = shot(40);
    expect(codes([...n].reverse().concat(n))).toEqual([]);
  });

  it("finds shots where everyone is small", () => {
    const shots = [{ n: 1, from: 0, to: 40 }];
    expect(codes(shot(40, () => ({ size: 0.15, head: [0.45, 0.4, 0.5, 0.45] })), { shots })).toEqual(["small 0-39"]);
  });
});

describe("faults of pictures", () => {
  const W = 8;
  const picture = (fill: (i: number) => number) => Uint8Array.from({ length: W * W }, (_, i) => fill(i));
  const scene = (k: number) => picture((i) => 60 + ((i * 37 + k) % 120));
  const seen = (pictures: Uint8Array[], opts = {}) => (pictureFindings(pictures, opts) as Finding[]).map((x) => `${x.code} ${x.from}-${x.to}`);

  it("finds black, plain, frozen and stray pictures", () => {
    const moving = Array.from({ length: 10 }, (_, i) => scene(i));
    expect(seen(moving)).toEqual([]);
    expect(seen([...moving, picture(() => 0), ...moving])).toContain("black 10-10");
    expect(seen([...moving, picture(() => 90)])).toContain("empty 10-10");
    expect(seen([...moving, ...Array.from({ length: 15 }, () => scene(99))], { first: 100 })).toEqual(["frozen 110-124"]);
    expect(seen([...moving.slice(0, 5), picture((i) => (i % 2) * 250), ...moving.slice(5)])).toEqual(["flash 5-5"]);
    // The same tones in other places: the camera shook.
    const bars = (k: number) => picture((i) => 40 + (((i + k) % W) >> 1) * 50);
    expect(seen([bars(0), bars(0), bars(2), bars(0), bars(0)])).toEqual([]);
  });

  it("knows a planned cut from one inside a shot", () => {
    const one = Array.from({ length: 8 }, () => scene(0));
    const two = Array.from({ length: 8 }, () => picture((i) => (i < 32 ? 250 : 5)));
    expect(seen([...one, ...two], { cuts: [0] })).toEqual(["cut-inside 8-8"]);
    expect(seen([...one, ...two], { cuts: [0, 8] })).toEqual([]);
  });
});

describe("faults of the edit", () => {
  const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });
  const captions = (over = {}) => ({
    id: "c", type: "captions", from: 0, durationInFrames: 300, mode: "line", maxWords: 2, style: { fontSize: 76, lineHeight: 1, maxWidth: 780 },
    transform: { x: 540, y: 1440 }, captions: [word("The", 0, 200), word("first", 200, 500), word("man.", 600, 900), word("He", 2000, 2200), word("ran", 2200, 2500)], ...over,
  });
  const comp = (clips: object[], over = {}) => ({ width: 1080, height: 1920, fps: 30, durationInFrames: 300, tracks: [{ kind: "text", clips }], ...over });
  const found = (c: object, shots: object[] = []) => (editFindings({ comp: c, shots }) as Finding[]).map((x) => x.code);

  it("pages captions as the engine does", () => {
    expect(captionPages(captions(), 30)).toEqual([
      { text: "The first", from: 0, said: 15, to: 18 },
      { text: "man.", from: 18, said: 27, to: 60 },
      { text: "He ran", from: 60, said: 75, to: 75 },
    ]);
    const box = captionBox(captions(), { text: "The first" }, { width: 1080, height: 1920 });
    expect(box[1]).toBeCloseTo((1440 - 38) / 1920, 5);
    expect((box[0] + box[2]) / 2).toBeCloseTo(0.5, 5);
  });

  it("finds captions out of their place, and asks before moving them", () => {
    expect(found(comp([captions()]))).toEqual([]);
    const moved = editFindings({ comp: comp([captions({ transform: { x: 566, y: 1619 } })]), shots: [] }) as Finding[];
    expect(moved.map((x) => x.code)).toEqual(["captions-off-center", "captions-low"]);
    for (const x of moved) expect(x.what).toContain("ask before moving");
    expect(found(comp([captions({ transform: { x: 566, y: 1000 } })], { width: 1920, height: 1080 }))).toEqual([]);
  });

  it("finds a caption left over from the shot before", () => {
    const shots = [{ n: 1, from: 0, to: 40 }, { n: 2, from: 40, to: 300 }];
    expect(found(comp([captions()]), shots)).toEqual(["caption-left"]);
  });

  it("finds sound that rises at the end, as a ducked music did", () => {
    const music = (keyframes: object[]) => ({ id: "m", type: "audio", name: "music", from: 0, durationInFrames: 300, volume: { keyframes } });
    const at = (frame: number, value: number) => ({ frame, value });
    expect(found(comp([music([at(0, 0.25), at(297, 0.25), at(300, 1)])]))).toEqual(["sound-rises"]);
    expect(found(comp([music([at(0, 0.25), at(297, 0.25)])]))).toEqual([]);
    expect(found(comp([music([at(0, 0.5), at(280, 0.5), at(299, 0)])]))).toEqual([]);
  });

  it("finds shots too short or all in one place, and too many of them or of sounds", () => {
    const shots = Array.from({ length: 10 }, (_, i) => ({ n: i + 1, from: i * 30, to: i * 30 + 30, place: i < 6 ? "road" : "room" }));
    expect(found(comp([]), shots)).toEqual(["many-shots", "same-place"]);
    expect(found(comp([]), [{ n: 1, from: 0, to: 20 }, { n: 2, from: 20, to: 160 }, { n: 3, from: 160, to: 300 }])).toEqual(["short-shot"]);
    const sounds = Array.from({ length: 12 }, (_, i) => ({ id: `sfx-${i}`, type: "audio", from: i, durationInFrames: 5, volume: 1 }));
    expect(found(comp(sounds))).toEqual(["many-sounds"]);
  });
});

describe("what to look at", () => {
  it("joins frames with small gaps", () => {
    expect(spans([9, 1, 2, 5, 20])).toEqual([[1, 5], [9, 9], [20, 20]]);
  });

  it("shows the most serious first and leaves out what is about the whole video", () => {
    const found = [
      { code: "many-shots", severity: "low", from: 0, to: 1793 },
      { code: "head-cut", severity: "medium", from: 10, to: 20 },
      { code: "vanishes", severity: "high", from: 50, to: 50 },
    ];
    expect(framesToSee(found)).toEqual([15, 49, 50]);
    expect(framesToSee(found, 2)).toEqual([49, 50]);
  });
});

describe("the frames a review keeps", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-frames-"));
  const of = (over = {}) => ({ cacheRoot: root, projectDir: root, bundleKey: "b", timeline: { a: 1 }, compositionId: "Main", width: 270, drawnWith: "true|full", ...over });

  it("uses them again for the same picture, and not for another", () => {
    const dir = frameFolder(of());
    keepFrame(dir, 3, Buffer.from("x"));
    expect(frameFolder(of())).toBe(dir);
    expect(missingFrames(frameFolder(of()), [2, 3])).toEqual([2]);
    for (const other of [{ bundleKey: "c" }, { timeline: { a: 2 } }, { compositionId: "B" }, { width: 480 }, { drawnWith: "false|software" }]) expect(frameFolder(of(other)), JSON.stringify(other)).not.toBe(dir);
  });

  it("keeps only the last few pictures' frames", () => {
    for (let i = 0; i < 6; i++) frameFolder(of({ bundleKey: `n${i}` }));
    expect(fs.readdirSync(path.join(root, "frames")).length).toBeLessThanOrEqual(3);
  });

  it("notices a media file replaced under its name", () => {
    const dir = frameFolder(of());
    fs.mkdirSync(path.join(root, "media"));
    fs.writeFileSync(path.join(root, "media", "a.png"), "one");
    expect(frameFolder(of())).not.toBe(dir);
  });

  it("draws neighbours together and lone frames as stills", () => {
    expect(runsOf([1, 2, 3, 4, 9, 20, 21])).toEqual({ runs: [[1, 4]], alone: [9, 20, 21] });
    expect(runsOf([7], 1)).toEqual({ runs: [[7, 7]], alone: [] });
    // A proxy's every-other frame: neighbours are two apart, and a gap a check left drawn splits the run.
    expect(runsOf([0, 2, 4, 6, 8, 14, 16], 4, 2)).toEqual({ runs: [[0, 8]], alone: [14, 16] });
    expect(frameWidth(240, 1080)).toBe(270);
    expect(frameWidth(300, 1080)).toBe(480);
    expect(frameWidth(1200, 1080)).toBe(1080);
    expect(framePath("d", 4)).toBe(path.join("d", "4.jpeg"));
  });
});

describe("what directed scenes say about their own plan", () => {
  const hidden = { code: "hidden", severity: "high", from: 120, to: 150, what: '"counter" hides guard from the camera in the framing at 120' };
  const slow = { code: "too-slow", severity: "low", from: 10, to: 90, what: "ana takes 80 frames for 0.5 m" };

  it("comes once however many pages logged it, the worst first", () => {
    expect(mergePlan([slow, hidden], [hidden], [slow, { ...slow, from: 300, to: 380 }])).toEqual([hidden, slow, { ...slow, from: 300, to: 380 }]);
  });

  it("drops what isn't an issue", () => {
    expect(mergePlan([null, { code: "x" }, { ...hidden, severity: "fatal" }, hidden])).toEqual([hidden]);
    expect(mergePlan([], [])).toEqual([]);
  });
});
