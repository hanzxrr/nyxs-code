import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadVideoGuide } from "@/lib/video/videoSkill";

// Remotion is only installed in the runtime. The kit takes a seeded number from it, nothing else.
vi.mock("remotion", () => ({
  random: (seed: string) => {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  },
}));

// Loaded by path at run time: the kit is typed with the runtime's packages, not the app's.
const kit = (file: string) => import(/* @vite-ignore */ `../../../../src-tauri/resources/video-template/nyxs/kit3d/${file}.ts`);
const { ACT_NAMES, direct, issuesAt, planLines } = await kit("direct");
const { chair, joined, moved, project, routeRound, stage, SAFE_TALL } = await kit("place");
const { clock } = await kit("clock");
const { pathAt } = await kit("math");

type V3 = readonly [number, number, number];
type AnyScene = ReturnType<typeof direct>;
const ASPECT = 9 / 16;

const ROOM = stage({
  marks: {
    desk: { pos: [-1, 0.8], note: "in front of the counter" },
    behind: [-2.3, -0.8],
    lift: [1.4, -1.6],
    far: [2.6, 0.6],
    door: { pos: [3.2, 2.4], out: true },
    chair: { pos: [0.2, 1.6], seat: true },
  },
  things: { dial: { pos: [1.4, 2.9, -2.4], size: [1.1, 0.6] }, book: { pos: [-2.2, 1.12, 0.3], size: [0.34, 0.24] } },
  solids: { counter: [[-3, 0, -0.3], [-1.6, 1.05, 0.5]], wall: [[-4, 0, -2.9], [4, 4, -2.5]] },
  room: { x: [-4, 4], z: [-2.5, 6], top: 4 },
});
const OPEN = stage({ marks: { a: [0, 0], b: [1.6, 0], c: [-3, 0], d: [0, -3] } });

const at = (scene: AnyScene, frame: number, point: V3) => project(scene.lens(frame), ASPECT, point);
const headOf = (scene: AnyScene, name: string, frame: number, height = 1.7) => {
  const p = scene.where(name, frame)!;
  return [at(scene, frame, [p[0], p[1] + height * 0.64, p[2]]), at(scene, frame, [p[0], p[1] + height, p[2]])];
};
const inSafe = (s: { x: number; y: number }, pad = 0.015) => s.x >= SAFE_TALL.left - pad && s.x <= 1 - SAFE_TALL.right + pad && s.y >= SAFE_TALL.top - pad && s.y <= 1 - SAFE_TALL.bottom + pad;
const codes = (scene: AnyScene) => scene.issues.map((i: { code: string }) => i.code);

describe("a place's stage", () => {
  it("puts floor marks on the floor and keeps things' sizes", () => {
    expect(ROOM.marks.desk.pos).toEqual([-1, 0, 0.8]);
    expect(ROOM.things.dial.size).toEqual([1.1, 0.6]);
    expect(stage({ things: { lamp: [0, 2, 0] } }).things.lamp.size).toEqual([0.5, 0.5]);
  });

  it("refuses a mark inside the furniture, which is how someone ended up inside a table", () => {
    expect(() => stage({ marks: { bad: [-2, 0] }, solids: { counter: [[-3, 0, -0.3], [-1.6, 1.05, 0.5]] } })).toThrow(/inside the solid "counter"/);
    expect(() => stage({ marks: { sofa: { pos: [-2, 0], seat: true } }, solids: { sofa0: [[-3, 0, -0.3], [-1.6, 0.5, 0.5]] } })).not.toThrow();
    expect(() => stage({ marks: { rug: [-2, 0] }, solids: { carpet: [[-3, 0, -0.3], [-1.6, 0.03, 0.5]] } })).not.toThrow();
  });

  it("moves with its place and joins with another without mixing names", () => {
    const there = moved(OPEN, [10, 0, -2]);
    expect(there.marks.b.pos).toEqual([11.6, 0, -2]);
    expect(() => joined(ROOM, OPEN)).not.toThrow();
    expect(() => joined(OPEN, OPEN)).toThrow(/both have "a"/);
  });
});

describe("framing by name", () => {
  const sizes = ["face", "close", "medium", "full", "wide", "far"] as const;
  const one = (size: (typeof sizes)[number], extra: object = {}) => direct({ stage: OPEN, length: 60, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size, ...extra }] });

  it("keeps the head inside the safe area at every size and makes it smaller from a face to a far view", () => {
    const tall = sizes.map((size) => {
      const scene = one(size);
      const [chin, top] = headOf(scene, "ana", 0);
      expect(inSafe(chin), `${size} chin ${JSON.stringify(chin)}`).toBe(true);
      expect(inSafe(top), `${size} top ${JSON.stringify(top)}`).toBe(true);
      expect(scene.issues, size).toEqual([]);
      return chin.y - top.y;
    });
    for (let i = 1; i < tall.length; i++) expect(tall[i]).toBeLessThan(tall[i - 1]);
    // A face fills a third of the picture's height or more; in a full shot the head is under a fifth.
    expect(tall[0]).toBeGreaterThan(0.3);
    expect(tall[3]).toBeLessThan(0.2);
    expect(tall[5]).toBeLessThan(0.07);
  });

  it("shows the whole body in a full shot, feet over the captions", () => {
    const scene = one("full");
    const feet = at(scene, 0, [0, 0, 0]);
    expect(feet.y).toBeLessThanOrEqual(1 - SAFE_TALL.bottom + 0.01);
    expect(feet.y).toBeGreaterThan(0.6);
  });

  it("stands on the side and at the height it is told", () => {
    const from = (side: string | number, height?: string) => one("full", { from: side, ...(height ? { height } : {}) }).lens(0).pos;
    expect(from("front")[2]).toBeGreaterThan(3);
    expect(from("left")[0]).toBeLessThan(-3);
    expect(from("right")[0]).toBeGreaterThan(3);
    expect(from("back")[2]).toBeLessThan(-3);
    expect(from(90)[0]).toBeGreaterThan(3);
    expect(from("front", "low")[1]).toBeLessThan(0.9);
    expect(from("front", "high")[1]).toBeGreaterThan(2.2);
    // Never under the floor, however low it is asked.
    expect(one("wide", { height: -30 }).lens(0).pos[1]).toBeGreaterThan(0.2);
  });

  it("fits two people and a thing, whatever their depths", () => {
    const pair = direct({ stage: OPEN, length: 30, cast: { ana: { at: "a" }, leo: { at: "d", height: 1.94 } }, camera: [{ at: 0, on: ["ana", "leo"], size: "full" }] });
    for (const [who, h] of [["ana", 1.7], ["leo", 1.94]] as const) {
      const p = pair.where(who, 0)!;
      expect(inSafe(at(pair, 0, [p[0], h, p[2]])), who).toBe(true);
      expect(inSafe(at(pair, 0, [p[0], 0.05, p[2]])), who).toBe(true);
    }
    const withThing = direct({ stage: ROOM, length: 30, cast: { guard: { at: "desk", height: 1.66 } }, camera: [{ at: 0, on: ["guard", "dial"], size: "wide" }] });
    expect(inSafe(at(withThing, 0, ROOM.things.dial.pos), 0.03)).toBe(true);
    expect(inSafe(at(withThing, 0, [-1, 1.5, 0.8]), 0.03)).toBe(true);
    expect(codes(withThing)).not.toContain("camera-outside");
  });

  it("looks along two people who stand side by side, so a narrow picture doesn't make them tiny", () => {
    const flat = direct({ stage: OPEN, length: 30, cast: { ana: { at: "c" }, leo: { at: "b" } }, camera: [{ at: 0, on: ["ana", "leo"], size: "full", from: "front" }] });
    const along = direct({ stage: OPEN, length: 30, cast: { ana: { at: "c" }, leo: { at: "b" } }, camera: [{ at: 0, on: ["ana", "leo"], size: "full" }] });
    const tallest = (scene: AnyScene) => Math.max(...["ana", "leo"].map((n) => { const [chin, top] = headOf(scene, n, 0); return chin.y - top.y; }));
    expect(tallest(along)).toBeGreaterThan(tallest(flat) * 1.25);
    expect(codes(flat)).toContain("small-pair");
  });

  it("fills the picture with a thing as a detail", () => {
    const scene = direct({ stage: ROOM, length: 30, camera: [{ at: 0, on: "dial", size: "detail" }] });
    const [l, r] = [at(scene, 0, [0.85, 2.9, -2.4]), at(scene, 0, [1.95, 2.9, -2.4])];
    expect(r.x - l.x).toBeGreaterThan(0.5);
    expect(inSafe(l) && inSafe(r)).toBe(true);
  });

  it("stays inside the walls with a wider lens instead of looking through them", () => {
    const tight = stage({ marks: { spot: [0, 0] }, room: { x: [-1.5, 1.5], z: [-1.5, 3.2], top: 2.6 } });
    const scene = direct({ stage: tight, length: 30, cast: { ana: { at: "spot" } }, camera: [{ at: 0, on: "ana", size: "full" }] });
    const lens = scene.lens(0);
    expect(lens.pos[2]).toBeLessThan(3.2);
    expect(lens.fov).toBeGreaterThan(45);
    expect(scene.issues).toEqual([]);
    expect(inSafe(at(scene, 0, [0, 1.7, 0]), 0.03)).toBe(true);
    const tiny = stage({ marks: { spot: [0, 0] }, room: { x: [-0.5, 0.5], z: [-0.5, 0.5], top: 2.6 } });
    expect(codes(direct({ stage: tiny, length: 30, cast: { ana: { at: "spot" } }, camera: [{ at: 0, on: "ana", size: "wide" }] }))).toContain("no-room");
  });

  it("goes over a shoulder: the far one in the safe middle, the near one turned away at the edge", () => {
    const scene = direct({ stage: OPEN, length: 60, cast: { ana: { at: "a" }, leo: { at: "d" } }, camera: [{ at: 0, on: "leo", past: "ana" }] });
    const [chin, top] = headOf(scene, "leo", 0);
    expect(inSafe(chin) && inSafe(top)).toBe(true);
    const near = at(scene, 0, [0, 1.5, 0]);
    expect(near.x).toBeGreaterThan(0.8);
    expect(near.z).toBeGreaterThan(1.8);
    expect(scene.actor("ana", 5)!.face).toBe("back");
  });

  it("lands on its frame: the move ends on the word, and with flow the moves are long with a held framing between", () => {
    const plan = (flow: boolean) => direct({ stage: ROOM, flow, length: 200, cast: { guard: { at: "desk" } }, camera: [{ at: 0, on: "guard", size: "wide" }, { at: 90, on: "dial", size: "detail" }, { at: 160, on: "guard", size: "close" }] });
    for (const scene of [plan(false), plan(true)]) {
      expect(inSafe(at(scene, 90, ROOM.things.dial.pos), 0.02)).toBe(true);
      const [chin, top] = headOf(scene, "guard", 160);
      expect(inSafe(chin, 0.03) && inSafe(top, 0.03)).toBe(true);
    }
    expect(plan(false).camera[1]).toMatchObject({ at: 66, over: 24 });
    // Two seconds or more, and most of the gap; never past the framing before.
    expect(plan(true).camera[1]).toMatchObject({ at: 30, over: 60 });
    expect(plan(true).camera[2]).toMatchObject({ at: 100, over: 60 });
    const long = direct({ stage: ROOM, flow: true, length: 400, cast: { guard: { at: "desk" } }, camera: [{ at: 0, on: "guard", size: "wide" }, { at: 300, on: "dial", size: "detail" }] });
    expect(long.camera[1]).toMatchObject({ at: 120, over: 180 });
  });

  it("holds the framing to the end of a long hold: the slow push starts from further back", () => {
    const scene = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size: "close" }] });
    for (const f of [0, 150, 299]) {
      const [chin, top] = headOf(scene, "ana", f);
      expect(inSafe(chin, 0.02) && inSafe(top, 0.02), `frame ${f}`).toBe(true);
    }
    const [first, last] = [headOf(scene, "ana", 0), headOf(scene, "ana", 299)].map(([chin, top]) => chin.y - top.y);
    expect(last).toBeGreaterThan(first * 1.1);
    expect(scene.lens(299).pos).not.toEqual(scene.lens(0).pos);
  });

  it("shoots tighter when the place has no room for the size asked, and says so", () => {
    const lift = stage({ marks: { rider: [0.05, 0.1] }, things: { display: { pos: [-0.35, 2.33, -0.95], size: [0.46, 0.2] } }, room: { x: [-1.07, 1.07], z: [-0.95, 1.5], top: 2.57 } });
    const scene = direct({ stage: lift, length: 60, cast: { boss: { at: "rider", height: 1.94 } }, camera: [{ at: 0, on: "boss", size: "full" }] });
    expect(scene.shots[0].size).not.toBe("full");
    expect(scene.issues.map((i: { code: string }) => i.code)).toEqual(["tighter"]);
    expect(scene.issues[0].what).toMatch(/no room for the framing at @0 as "full": it is shot as "(medium|close|face)"/);
    const [chin, top] = headOf(scene, "boss", 0, 1.94);
    expect(inSafe(chin, 0.03) && inSafe(top, 0.03)).toBe(true);
    const lens = scene.lens(0);
    expect(lens.pos[2]).toBeLessThan(1.5);
    expect(Math.abs(lens.pos[0])).toBeLessThan(1.07);
  });

  it("never stands the camera inside the furniture", () => {
    const scene = direct({ stage: ROOM, length: 60, cast: { guard: { at: "behind" } }, camera: [{ at: 0, on: "guard", size: "medium", from: "front", push: 0 }] });
    const p = scene.lens(0).pos;
    const { min, max } = ROOM.solids.counter;
    expect(p[0] > min[0] && p[0] < max[0] && p[1] < max[1] && p[2] > min[2] && p[2] < max[2]).toBe(false);
    expect(codes(scene)).not.toContain("camera-inside");
  });

  it("stays on the side of the last framing instead of crossing the room, and says when it is made to", () => {
    const scene = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a" }, leo: { at: "b" } }, camera: [{ at: 0, on: "ana", size: "full", from: "front-right" }, { at: 100, on: "leo", size: "close" }, { at: 200, on: ["ana", "leo"], size: "full" }] });
    const sides = scene.describe().filter((l: string) => l.startsWith("framing")).map((l: string) => Number(/from (-?[\d.]+) around/.exec(l)![1]));
    expect(sides[0]).toBe(35);
    expect(sides[1]).toBeGreaterThan(0);
    expect(Math.abs(sides[2] - sides[1])).toBeLessThan(60);
    expect(codes(scene)).not.toContain("swing");
    const spun = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size: "full", from: "left" }, { at: 100, on: "ana", size: "close", from: "right" }] });
    expect(codes(spun)).toContain("swing");
    const cut = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size: "full", from: "left" }, { at: 100, on: "ana", size: "close", from: "right", cut: true }] });
    expect(codes(cut)).not.toContain("swing");
  });

  it("tells its plan in lines, to see why something looks as it does", () => {
    const scene = direct({ stage: ROOM, length: 200, cast: { guard: { at: "desk", beats: [{ at: 10, go: "behind" }] } }, camera: [{ at: 0, on: "guard", size: "wide" }] });
    const lines = scene.describe();
    expect(lines[0]).toMatch(/^framing at @0 on guard, wide: lens at \(.*\) looking at \(.*\), \d+ degrees/);
    expect(lines.some((l: string) => /^guard walks @10 to @\d+, [\d.]+ m, .* round \d corner/.test(l))).toBe(true);
  });

  it("names the framings for the shot list", () => {
    const scene = direct({ stage: ROOM, length: 100, cast: { guard: { at: "desk" } }, camera: [{ at: 0, on: ["guard", "dial"], size: "wide" }, { at: 60, on: "dial" }] });
    expect(scene.shots).toEqual([{ from: 0, to: 60, on: ["guard", "dial"], size: "wide" }, { from: 60, to: 100, on: ["dial"], size: "face" }]);
  });
});

describe("people who walk", () => {
  it("walk from mark to mark at a person's pace and stop there", () => {
    const scene = direct({ stage: OPEN, length: 200, cast: { ana: { at: "c", beats: [{ at: 20, go: "b" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(scene.where("ana", 0)).toEqual([-3, 0, 0]);
    const path = scene.actor("ana", 0)!.path!;
    const arrive = path.at(-1)!.at;
    // 4.6 m at 1.3 m/s is about 3.5 s.
    expect(arrive - 20).toBeGreaterThan(95);
    expect(arrive - 20).toBeLessThan(115);
    expect(scene.where("ana", arrive + 5)).toEqual([1.6, 0, 0]);
    for (let f = 21; f < arrive; f++) {
      const [a, b] = [pathAt(path, f - 1), pathAt(path, f)];
      expect(Math.hypot(b[0] - a[0], b[2] - a[2]) * 30).toBeLessThan(1.3 * 1.5);
    }
    expect(scene.actor("ana", 60)!.face).toBe("auto");
    expect(codes(scene)).not.toContain("too-fast");
  });

  it("go round the furniture and never through it", () => {
    const scene = direct({ stage: ROOM, length: 300, cast: { guard: { at: "desk", beats: [{ at: 10, go: "behind" }] } }, camera: [{ at: 0, on: "guard", size: "wide" }] });
    const { min, max } = ROOM.solids.counter;
    for (let f = 0; f < 300; f += 2) {
      const p = scene.where("guard", f)!;
      expect(p[0] > min[0] && p[0] < max[0] && p[2] > min[2] && p[2] < max[2], `frame ${f}: ${p}`).toBe(false);
    }
    expect(scene.where("guard", 299)).toEqual([-2.3, 0, -0.8]);
    expect(codes(scene)).not.toContain("through");
    expect(routeRound([-1, 0, 0.8], [-2.3, 0, -0.8], [ROOM.solids.counter])!.length).toBeGreaterThan(2);
  });

  it("say when the frames given make someone fly or shuffle", () => {
    const fast = direct({ stage: OPEN, length: 100, cast: { ana: { at: "c", beats: [{ at: 10, go: "b", arrive: 30 }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(codes(fast)).toContain("too-fast");
    const running = direct({ stage: OPEN, length: 100, cast: { ana: { at: "c", beats: [{ at: 10, go: "b", pace: "run" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(codes(running)).not.toContain("too-fast");
    const slow = direct({ stage: OPEN, length: 600, cast: { ana: { at: "a", beats: [{ at: 10, go: "b", arrive: 400 }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(codes(slow)).toContain("too-slow");
  });

  it("come in from a side of the picture the camera doesn't see, and aren't there before", () => {
    for (const side of ["left", "right"] as const) {
      const scene = direct({ stage: OPEN, length: 200, cast: { ana: { at: "a" }, leo: { beats: [{ at: 40, enter: side, to: "b" }] } }, camera: [{ at: 0, on: "ana", size: "full" }] });
      expect(scene.actor("leo", 39)).toBeNull();
      const first = scene.where("leo", 40)!;
      const seen = at(scene, 40, [first[0], 0.85, first[2]]);
      expect(side === "left" ? seen.x < -0.05 : seen.x > 1.05, `${side}: ${seen.x}`).toBe(true);
      expect(scene.where("leo", 199)).toEqual([1.6, 0, 0]);
      expect(codes(scene)).not.toContain("pop");
    }
  });

  it("frame where someone is going while they come in, and stay while they leave", () => {
    const scene = direct({ stage: OPEN, length: 300, cast: { leo: { beats: [{ at: 20, enter: "left", to: "a" }, { at: 200, exit: "right" }] } }, camera: [{ at: 0, on: "leo", size: "full" }] });
    const head = at(scene, 0, [0, 1.6, 0]);
    expect(inSafe(head)).toBe(true);
    // The framing waits where it will stand; only the slow push moves.
    expect(scene.lens(0).look).toEqual(scene.lens(19).look);
    expect(inSafe(at(scene, 150, [0, 1.6, 0]))).toBe(true);
    expect(scene.actor("leo", 299)).toBeNull();
    const last = scene.shots.length && scene.where("leo", 200)!;
    expect(last).toEqual([0, 0, 0]);
    expect(codes(scene)).toEqual(expect.not.arrayContaining(["pop", "subject-out"]));
  });

  it("leave by a side that is out of the picture when they get there, though the camera moves meanwhile", () => {
    const scene = direct({
      stage: OPEN, length: 400, flow: true,
      cast: { ana: { at: "a" }, leo: { at: "b", beats: [{ at: 60, exit: "right" }] } },
      camera: [{ at: 0, on: ["ana", "leo"], size: "full" }, { at: 200, on: "ana", size: "close", from: "left" }],
    });
    expect(codes(scene)).not.toContain("pop");
    expect(scene.actor("leo", 399)).toBeNull();
  });

  it("leave by a side without walking through the building beside them", () => {
    const street = stage({ marks: { door: [0.8, 4] }, solids: { tower: [[-3.5, 0, -3], [3.5, 30, 3]] } });
    const scene = direct({ stage: street, length: 300, cast: { ana: { at: "door", beats: [{ at: 30, exit: "left" }] } }, camera: [{ at: 0, on: "ana", size: "medium", from: "front-right" }] });
    for (let f = 0; f < 300; f += 3) {
      const p = scene.where("ana", f);
      if (p) expect(p[2] > 3, `frame ${f}: ${p}`).toBe(true);
    }
    expect(codes(scene)).toEqual(expect.not.arrayContaining(["inside", "pop", "through"]));
  });

  it("come from far enough to walk, when the frame they arrive on is given", () => {
    const scene = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a" }, leo: { beats: [{ at: 0, enter: "left", to: "b", arrive: 150 }] } }, camera: [{ at: 0, on: "ana", size: "close" }] });
    const path = scene.actor("leo", 0)!.path!;
    const metres = Math.hypot(path[0].pos[0] - 1.6, path[0].pos[2]);
    expect(metres / 5).toBeGreaterThan(0.9);
    expect(codes(scene)).not.toContain("too-slow");
  });

  it("flag someone who appears or vanishes in view", () => {
    const pops = stage({ marks: { a: [0, 0], spot: [1.2, 0], hall: { pos: [1.2, -0.4], out: true } } });
    const seen = direct({ stage: pops, length: 120, cast: { ana: { at: "a" }, leo: { beats: [{ at: 40, enter: "spot", to: ["spot", 0.3, 0.4] }] } }, camera: [{ at: 0, on: ["ana", "spot"], size: "full", from: "front" }] });
    expect(codes(seen)).toContain("pop");
    const hidden = direct({ stage: pops, length: 120, cast: { ana: { at: "a" }, leo: { beats: [{ at: 40, enter: "hall", to: "spot" }] } }, camera: [{ at: 0, on: ["ana", "spot"], size: "full", from: "front" }] });
    expect(codes(hidden)).not.toContain("pop");
  });

  it("follow a walker with the camera, and say so when told not to and it leaves the picture", () => {
    const cast = { ana: { at: "c" as const, beats: [{ at: 30, go: "far" as const }] } };
    const wide = stage({ marks: { c: [-5, 0], far: [6, 0] } });
    const followed = direct({ stage: wide, length: 400, cast, camera: [{ at: 0, on: "ana", size: "full", from: "front" }] });
    for (let f = 0; f < 400; f += 10) {
      const [chin, top] = headOf(followed, "ana", f);
      expect(inSafe(chin, 0.03) && inSafe(top, 0.03), `frame ${f}`).toBe(true);
    }
    expect(codes(followed)).not.toContain("subject-out");
    const fixed = direct({ stage: wide, length: 400, cast, camera: [{ at: 0, on: "ana", size: "full", from: "front", follow: false }] });
    expect(codes(fixed)).toContain("subject-out");
  });

  it("sit when they get to a seat and stand to leave it", () => {
    const scene = direct({ stage: ROOM, length: 400, cast: { ana: { at: "far", beats: [{ at: 10, go: "chair" }, { at: 250, go: "far" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    const poses = scene.actor("ana", 0)!.pose.map((k: { pose: unknown }) => k.pose);
    expect(poses).toEqual(["stand", "sit", "stand"]);
    expect(codes(scene)).not.toContain("inside");
    // ROOM's chair has no solid: the plan says so before anything is drawn.
    expect(codes(scene)).toContain("seat-alone");
  });

  it("make a chair's seat and solid together, the seat towards its front, and sit there without a warning", () => {
    const c = chair([1, 2], 90);
    expect(c.mark.seat).toBe(0.45);
    expect(c.mark.pos[0]).toBeCloseTo(1.08);
    const room = stage({ marks: { door: [4, 2], seat: c.mark }, solids: { chair: c.solid } });
    const scene = direct({ stage: room, length: 200, cast: { ana: { at: "door", beats: [{ at: 5, go: "seat" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(codes(scene)).toEqual(expect.not.arrayContaining(["seat-alone", "through", "inside"]));
    // In from its front (+x at a turn of 90), the side it faces.
    expect(routeRound([1, 0, 4], c.mark.pos, [c.solid])!.at(-2)![0]).toBeGreaterThan(c.solid.max[0]);
  });

  it("walk round a table to a chair's seat and in from its free side, instead of through the furniture", () => {
    // The couple of shed-dulwich (2026-12-06): the seat is inside its chair, so the old way found no route
    // round anything and walked straight through the other chair and the table.
    const garden = stage({
      marks: { gate: [3.5, 1.3], red: { pos: [-1.09, 0.1], seat: 0.49 } },
      solids: { table: [[-0.75, 0, -0.25], [0.15, 0.74, 0.45]], red: [[-1.39, 0, -0.12], [-0.95, 0.97, 0.32]], blue: [[0.35, 0, -0.12], [0.79, 0.97, 0.32]] },
    });
    const scene = direct({ stage: garden, length: 300, cast: { her: { at: "gate", beats: [{ at: 10, go: "red" }] } }, camera: [{ at: 0, on: "her", size: "wide" }] });
    const { table, blue, red } = garden.solids;
    for (let f = 0; f < 300; f += 2) {
      const p = scene.where("her", f)!;
      for (const s of [table, blue]) expect(p[0] > s.min[0] && p[0] < s.max[0] && p[2] > s.min[2] && p[2] < s.max[2], `frame ${f}: ${p}`).toBe(false);
    }
    // Into the chair from the side towards her, not over the table's side.
    const route = routeRound([3.5, 0, 1.3], [-1.09, 0, 0.1], [table, red, blue])!;
    expect(route.at(-2)![2]).toBeGreaterThan(red.max[2]);
    expect(route.at(-1)).toEqual([-1.09, 0, 0.1]);
    expect(codes(scene)).toEqual(expect.not.arrayContaining(["through", "inside", "seat-alone"]));
    expect(scene.actor("her", 299)!.seat).toBe(0.49);
    expect(scene.actor("her", 5)!.seat).toBeUndefined();
  });

  it("tell how high the seat is: a kitchen chair by default, kept while getting up", () => {
    const scene = direct({ stage: ROOM, length: 400, cast: { ana: { at: "chair", beats: [{ at: 200, go: "far" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(scene.actor("ana", 0)!.seat).toBe(0.45);
    // Where it is and how high its top is, so the figure sits on it and stays clear of the chair while it gets up.
    expect(scene.actor("ana", 0)!.seatAt).toEqual([0.2, 0.45, 1.6]);
    expect(scene.actor("ana", 205)!.seatAt).toEqual([0.2, 0.45, 1.6]);
    expect(scene.actor("ana", 280)!.seat).toBeUndefined();
  });
});

describe("what people do", () => {
  const acting = (beats: object[], extra: object = {}) => direct({ stage: ROOM, length: 300, cast: { guard: { at: "desk", ...extra, beats }, boss: { at: "far", height: 1.94 } }, camera: [{ at: 0, on: ["guard", "boss"], size: "full" }] });

  it("turns a flinch into a crouch that lands on the frame and gets up again, scared only meanwhile", () => {
    const a = acting([{ at: 50, do: "flinch" }], { feel: "worried" }).actor("guard", 0)!;
    expect(a.pose).toEqual([{ at: 0, pose: "stand" }, { at: 50, pose: "crouch", over: 5 }, { at: 66, pose: "stand", over: 10 }]);
    expect(a.expression).toEqual([{ at: 0, expression: "worried" }, { at: 50, expression: "scared" }, { at: 76, expression: "worried" }]);
  });

  it("winds up before a gesture and holds it as long as told", () => {
    const a = acting([{ at: 80, do: "point", for: 20 }]).actor("guard", 0)!;
    expect(a.pose.map((k: { at: number }) => k.at)).toEqual([0, 76, 80, 100]);
    expect(a.pose[2]).toEqual({ at: 80, pose: "point", over: 6 });
    expect(a.pose[3].pose).toBe("stand");
    // The wind-up goes the other way: down and back.
    expect(a.pose[1].pose.squash).toBeGreaterThan(0);
    expect(a.pose[1].pose.lean).toBeLessThan(0);
  });

  it("keeps a way of standing until another, and drops a gesture's way back when the next one starts first", () => {
    const a = acting([{ at: 20, do: "crossed" }, { at: 60, do: "shrug" }, { at: 70, do: "point" }]).actor("guard", 0)!;
    const names = a.pose.filter((k: { pose: unknown }) => typeof k.pose === "string").map((k: { at: number; pose: string }) => `${k.at}:${k.pose}`);
    expect(names).toEqual(["0:stand", "20:crossed", "60:shrug", "70:point", "110:crossed"]);
  });

  it("laughs with the body and never poses a walk on someone standing", () => {
    const a = acting([{ at: 30, do: "laugh" }, { at: 120, do: "nod" }, { at: 160, do: "stamp" }]).actor("guard", 0)!;
    expect(a.pose.length).toBeGreaterThan(12);
    expect(a.pose.some((k: { pose: unknown }) => k.pose === "walk" || k.pose === "run")).toBe(false);
    expect(a.expression.map((k: { expression: string }) => k.expression)).toEqual(["neutral", "laugh", "neutral"]);
    expect(acting([{ at: 160, do: "stamp" }]).shakes).toEqual([{ at: 162, strength: 0.05, over: 6 }]);
  });

  it("points the eyes at a thing or a person, and the body a little after", () => {
    const scene = acting([{ at: 40, look: "boss" }, { at: 120, look: "camera" }]);
    expect(scene.actor("guard", 10)!.gaze).toEqual([0, 0]);
    // The boss is to the guard's right in the picture, and taller.
    const g = scene.actor("guard", 80)!.gaze;
    expect(g[0]).toBeGreaterThan(0.4);
    expect(g[1]).toBeLessThanOrEqual(0);
    expect(scene.actor("guard", 41)!.face).toBe(0);
    expect(scene.actor("guard", 80)!.face).toBeGreaterThan(0.25);
    expect(scene.actor("guard", 140)!.face).toBe(0);
    expect(scene.actor("guard", 140)!.gaze).toEqual([0, 0]);
    // No jump on the way: a turn takes its frames.
    for (let f = 41; f < 60; f++) expect(Math.abs((scene.actor("guard", f)!.face as number) - (scene.actor("guard", f - 1)!.face as number))).toBeLessThan(0.2);
  });

  it("turns its back to look at what is behind it", () => {
    const scene = direct({ stage: OPEN, length: 100, cast: { ana: { at: "a", beats: [{ at: 20, turn: "d" }] } }, camera: [{ at: 0, on: "ana", size: "full", from: "front" }] });
    expect(scene.actor("ana", 10)!.face).toBe(0);
    expect(scene.actor("ana", 40)!.face).toBe("back");
    expect(direct({ stage: OPEN, length: 100, cast: { ana: { at: "a", turn: -0.6 } }, camera: [{ at: 0, on: "ana" }] }).actor("ana", 50)!.face).toBe(-0.6);
  });

  it("talks only while its line lasts", () => {
    const mouth = (f: number) => (f % 2 ? 1 : 0.5);
    const scene = acting([{ at: 100, say: 160, mouth }]);
    expect(scene.actor("guard", 99)!.talk).toBeUndefined();
    expect(scene.actor("guard", 120)!.talk).toBe(mouth);
    expect(scene.actor("guard", 160)!.talk).toBeUndefined();
  });

  it("passes a prop from a table to a hand, to another hand and back down, never out of nowhere", () => {
    const scene = direct({
      stage: ROOM, length: 300, props: { logbook: "book" },
      cast: { guard: { at: "desk", holds: "mug", beats: [{ at: 40, take: "logbook" }, { at: 100, give: "logbook", to: "boss" }] }, boss: { at: ["desk", 0.9, 0.2], beats: [{ at: 180, put: "logbook", on: "book" }] } },
      camera: [{ at: 0, on: ["guard", "boss"], size: "full" }],
    });
    expect(scene.rests("logbook", 0)).toBe("book");
    expect(scene.held("guard", 0)).toEqual(["mug"]);
    expect(scene.held("guard", 60).sort()).toEqual(["logbook", "mug"]);
    expect(scene.rests("logbook", 60)).toBeNull();
    expect(scene.held("boss", 120)).toEqual(["logbook"]);
    expect(scene.held("guard", 120)).toEqual(["mug"]);
    expect(scene.rests("logbook", 200)).toBe("book");
    expect(codes(scene)).not.toContain("prop-pop");
    const magic = direct({ stage: ROOM, length: 100, cast: { guard: { at: "desk", beats: [{ at: 40, take: "note" }] } }, camera: [{ at: 0, on: "guard" }] });
    expect(codes(magic)).toContain("prop-pop");
    expect(() => direct({ stage: ROOM, length: 100, cast: { guard: { at: "desk", beats: [{ at: 40, give: "note", to: "guard" }] } }, camera: [{ at: 0, on: "guard" }] })).toThrow(/without holding it/);
  });

  it("opens and closes things on their frames", () => {
    const scene = direct({ stage: OPEN, length: 200, cues: { doors: { at: 50, over: 20 }, cupboard: { at: 30, over: 10, until: 100 }, lamp: 80 }, camera: [{ at: 0, on: "a" }] });
    expect(scene.cue("doors", 49)).toBe(0);
    expect(scene.cue("doors", 60)).toBeCloseTo(0.5, 5);
    expect(scene.cue("doors", 90)).toBe(1);
    expect(scene.cue("cupboard", 60)).toBe(1);
    expect(scene.cue("cupboard", 140)).toBe(0);
    expect(scene.cue("lamp", 120)).toBe(1);
    expect(() => scene.cue("window", 0)).toThrow(/doors, cupboard, lamp/);
  });
});

describe("the plan, checked before drawing", () => {
  it("says who is hidden behind what", () => {
    const scene = direct({ stage: ROOM, length: 60, cast: { kid: { at: "behind", height: 0.95 } }, camera: [{ at: 0, on: "kid", size: "full", from: "front", height: "low" }] });
    expect(scene.issues.find((i: { code: string }) => i.code === "hidden")?.what).toMatch(/"counter" hides kid/);
    const clear = direct({ stage: ROOM, length: 60, cast: { guard: { at: "behind" } }, camera: [{ at: 0, on: "guard", size: "medium" }] });
    expect(codes(clear)).not.toContain("hidden");
  });

  it("doesn't call a thing hidden by the furniture it is part of", () => {
    const bedroom = stage({ things: { bed: { pos: [0, 0.5, -2], size: [1.8, 0.8] } }, solids: { bedframe: [[-0.9, 0, -3], [0.9, 0.6, -1]] } });
    expect(codes(direct({ stage: bedroom, length: 30, camera: [{ at: 0, on: "bed", size: "medium", height: "high" }] }))).not.toContain("hidden");
  });

  it("shows the hands in a close shot of someone who holds something, and says when a face leaves them under the captions", () => {
    const shot = (size: string, holds?: string) => direct({ stage: OPEN, length: 60, cast: { ana: { at: "a", ...(holds ? { holds } : {}) } }, camera: [{ at: 0, on: "ana", size, push: 0 }] });
    const hands = (scene: AnyScene) => at(scene, 0, [0, 1.7 * 0.34, 0]).y;
    expect(hands(shot("close", "phone"))).toBeLessThan(1 - SAFE_TALL.bottom);
    expect(hands(shot("close"))).toBeGreaterThan(1 - SAFE_TALL.bottom);
    expect(codes(shot("close", "phone"))).not.toContain("held-low");
    expect(shot("face", "phone").issues.find((i: { code: string }) => i.code === "held-low")?.what).toMatch(/ana holds "phone" under the captions/);
  });

  it("passes a prop between two people whatever order they are listed in", () => {
    const scene = direct({
      stage: OPEN, length: 200,
      cast: { leo: { at: "b", beats: [{ at: 120, put: "note", on: "c" }] }, ana: { at: "a", holds: "note", beats: [{ at: 40, give: "note", to: "leo" }] } },
      camera: [{ at: 0, on: ["ana", "leo"], size: "full" }],
    });
    expect(scene.held("leo", 60)).toEqual(["note"]);
    expect(scene.rests("note", 150)).toBe("c");
  });

  it("says when someone is put inside the furniture by a typed point", () => {
    const scene = direct({ stage: ROOM, length: 60, cast: { ana: { at: [-2.2, 0, 0.1] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(codes(scene)).toContain("inside");
  });

  it("says when two stand on the same spot, or one covers the other's face", () => {
    const same = direct({ stage: OPEN, length: 90, cast: { ana: { at: "a" }, leo: { at: ["a", 0.1, 0.05] } }, camera: [{ at: 0, on: "ana", size: "full" }] });
    expect(codes(same)).toContain("on-top");
    const front = direct({ stage: OPEN, length: 90, cast: { ana: { at: "d" }, leo: { at: ["d", 0.05, 1.4] } }, camera: [{ at: 0, on: "ana", size: "close", from: "front" }] });
    expect(codes(front)).toContain("covered");
  });

  it("says when a reaction happens where nobody sees it", () => {
    const scene = direct({ stage: ROOM, length: 120, cast: { guard: { at: "desk", beats: [{ at: 60, do: "flinch" }] } }, camera: [{ at: 0, on: "dial", size: "detail" }] });
    expect(codes(scene)).toContain("unseen");
    const tiny = direct({ stage: OPEN, length: 120, cast: { ana: { at: "a", beats: [{ at: 60, feel: "shock" }] } }, camera: [{ at: 0, on: "ana", size: 0.12 }] });
    expect(codes(tiny)).toContain("tiny-face");
  });

  it("says when the camera crosses a solid, jerks, or repeats itself", () => {
    const through = direct({ stage: ROOM, length: 120, cast: { guard: { at: "desk" } }, camera: [{ at: 0, pos: [-2.2, 0.6, 0.1], look: [-1, 1.2, 0.8] }, { at: 60, on: "guard" }] });
    expect(codes(through)).toContain("camera-inside");
    const jerk = direct({ stage: OPEN, length: 120, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size: "wide" }, { at: 60, on: "ana", size: "face", over: 6 }] });
    expect(codes(jerk)).toContain("quick-move");
    const cut = direct({ stage: OPEN, length: 120, cast: { ana: { at: "a" } }, camera: [{ at: 0, on: "ana", size: "wide" }, { at: 60, on: "ana", size: "face", cut: true }] });
    expect(codes(cut)).not.toContain("quick-move");
    const same = direct({ stage: OPEN, length: 200, cast: { ana: { at: "a" }, leo: { at: "b" } }, camera: [{ at: 0, on: "ana" }, { at: 60, on: "leo" }, { at: 120, on: "ana" }] });
    expect(codes(same)).toContain("same-angle");
  });

  it("says when nothing happens for a long while", () => {
    const scene = direct({ stage: OPEN, length: 300, cast: { ana: { at: "a", beats: [{ at: 20, do: "wave" }] } }, camera: [{ at: 0, on: "ana" }] });
    expect(scene.issues.find((i: { code: string }) => i.code === "nothing-happens")).toMatchObject({ from: 20, to: 300 });
  });

  it("lists the names there are when one is wrong", () => {
    expect(() => direct({ stage: ROOM, length: 60, cast: { guard: { at: "desks" } }, camera: [{ at: 0, on: "guard" }] })).toThrow(/No mark "desks".*desk, behind, lift/);
    expect(() => direct({ stage: ROOM, length: 60, cast: { guard: { at: "desk" } }, camera: [{ at: 0, on: "gard" }] })).toThrow(/Nothing is called "gard".*Characters: guard.*Things: dial, book/);
    expect(() => direct({ stage: ROOM, length: 60, cast: { guard: { at: "desk", beats: [{ at: 5, do: "flinche" }] } }, camera: [{ at: 0, on: "guard" }] })).toThrow(/No action "flinche".*flinch/);
    expect(() => direct({ stage: ROOM, length: 60, cast: { guard: { at: "desk", beats: [{ at: 5, feel: "frightened" }] } }, camera: [{ at: 0, on: "guard" }] })).toThrow(/No expression "frightened".*scared/);
    expect(() => direct({ stage: ROOM, length: 60, cast: { guard: {} }, camera: [{ at: 0, on: "guard" }] })).toThrow(/guard has no `at`/);
    expect(() => direct({ stage: ROOM, length: 60, cast: { dial: { at: "desk" } }, camera: [{ at: 0, on: "dial" }] })).toThrow(/a character and also a thing/);
    expect(() => direct({ stage: ROOM, length: 60, camera: [] })).toThrow(/no camera/);
  });

  it("sorts what it found, the worst first, and writes it with the frames of the whole video", () => {
    const scene = direct({ stage: ROOM, length: 300, cast: { ana: { at: [-2.2, 0, 0.1], beats: [{ at: 10, take: "note" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    const levels = scene.issues.map((i: { severity: string }) => i.severity);
    expect(levels).toEqual([...levels].sort((a, b) => ["high", "medium", "low"].indexOf(a) - ["high", "medium", "low"].indexOf(b)));
    // Frames inside the texts move with the scene.
    expect(planLines([{ code: "pop", severity: "high", from: 10, to: 10, what: "leo appears at @10" }, { code: "covered", severity: "medium", from: 5, to: 40, what: "in the framing at @0" }], 100)).toEqual(["[high] pop 110: leo appears at 110", "[medium] covered 105-140: in the framing at 100"]);
    expect(issuesAt(scene.issues, 700).every((i: { what: string }) => !i.what.includes("@"))).toBe(true);
    expect(issuesAt(scene.issues, 700)[0].from).toBe(scene.issues[0].from + 700);
  });

  it("finds nothing wrong in a plain scene told well", () => {
    const scene = direct({
      stage: ROOM, length: 240, flow: true, props: { logbook: "book" },
      cast: {
        guard: { at: "desk", height: 1.66, wide: 1.3, holds: "mug", feel: "worried", look: "dial", beats: [{ at: 12, do: "flinch" }, { at: 110, look: "boss" }, { at: 150, do: "shrug", feel: "sad" }] },
        boss: { height: 1.94, wide: 0.8, beats: [{ at: 80, enter: "door", to: "far" }, { at: 150, do: "laugh" }, { at: 200, look: "guard" }] },
      },
      camera: [{ at: 0, on: ["guard", "dial"], size: "wide" }, { at: 70, on: "dial", size: "detail" }, { at: 150, on: ["guard", "boss"], size: "full" }, { at: 220, on: "boss", size: "close" }],
    });
    expect(scene.issues.filter((i: { severity: string }) => i.severity !== "low")).toEqual([]);
  });
});

describe("the clock of a narrated scene", () => {
  const words = ["Every", "night", "it", "stops.", "The", "guard", "blames", "a", "ghost,", "a", "ghost!"].map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 300 }));
  const lines = ["Every night it stops.", "The guard blames a ghost, a ghost!"];
  const t = clock(words, lines);

  it("gives every frame from the voice's own words", () => {
    expect(t.line(1)).toBe(0);
    expect(t.line(2)).toBe(48);
    expect(t.lineEnd(1)).toBe(45);
    expect(t.word(1, "stops")).toBe(34);
    expect(t.word(1, "stops", 0)).toBe(36);
    expect(t.word(2, "ghost", 0, 1)).toBe(120);
    expect(t.end).toBe(132);
  });

  it("counts from where a scene starts", () => {
    const scene = t.from(48);
    expect(scene.line(2)).toBe(0);
    expect(scene.word(2, "guard", 0)).toBe(12);
    expect(scene.from(12).word(2, "guard", 0)).toBe(0);
  });

  it("opens the mouth only on the words of its line, and makes a beat of it", () => {
    const beat = t.say(2, "blames");
    expect(beat).toMatchObject({ at: 72, say: 129 });
    expect(beat.mouth(60)).toBeGreaterThan(0);
    expect(beat.mouth(70)).toBe(0);
    expect(t.mouth(1)(60)).toBe(0);
    expect(t.from(48).mouth(2)(12)).toBeGreaterThan(0);
  });

  it("refuses a voice that doesn't say the script, and a word that isn't in the line", () => {
    expect(() => clock(words.slice(1), lines)).toThrow(/voice has 10 words and the script 11/);
    expect(() => clock(words.map((w, i) => (i === 5 ? { ...w, text: "guide" } : w)), lines)).toThrow(/says "guide" where the script says "guard"/);
    expect(() => t.word(1, "ghost")).toThrow(/Line 1 has no word "ghost".*Every night it stops/);
    expect(() => t.line(3)).toThrow(/no line 3/);
  });
});

describe("the recipe the agent reads", () => {
  let guide = "";
  beforeAll(async () => {
    guide = await loadVideoGuide();
  });

  it("tells it to direct by name, with the pieces there are", () => {
    for (const piece of ["Direct a scene by name", "direct({", "<Directed scene=", "<Actor name=", "stage({", "clock(words, LINES)", "scene.cue(", "scene.rests(", "<Marks stage=", "overview(S)", "scene.describe()"]) expect(guide, piece).toContain(piece);
    expect(guide).toMatch(/Direct every scene with people by name/);
    expect(guide).toMatch(/A place exports its `stage`/);
  });

  it("lists exactly the gestures and ways to stand the kit has", () => {
    const listed = (after: string) => /\(`([a-zA-Z ]+)`\)/.exec(guide.slice(guide.indexOf(after)))![1].split(" ").sort();
    expect(listed("gestures that end by themselves")).toEqual([...ACT_NAMES.gestures].sort());
    expect(listed("ways to stand that stay")).toEqual([...ACT_NAMES.stances].sort());
  });
});

describe("sitting on a chair", () => {
  // A chair facing +x at the middle, and a door in front of it: whoever comes in walks to the chair's front.
  const seats = () => {
    const c = chair([0, 0], 90);
    return stage({ marks: { seat: c.mark, door: [3, 0.4], side: [0, 2.5] }, things: { lamp: { pos: [0, 1.2, -2.5], size: 0.4 } }, solids: { chair: c.solid } });
  };
  const yawAt = (scene: AnyScene, name: string, f: number) => scene.actor(name, f)!.yaw as number;
  const turnOf = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
  const seatedAt = (scene: AnyScene, name: string, f: number) =>
    scene
      .actor(name, f)!
      .pose.filter((k: { at: number }) => k.at <= f)
      .every((k: { at: number; pose: string | { sit?: number } }) => k.pose === "sit" || (typeof k.pose === "object" && k.pose.sit === 1));

  it("knows which way a seat faces, from chair() or from where the mark sits in its solid", () => {
    expect(seats().marks.seat.face).toBe(90);
    const s = stage({ marks: { bench: { pos: [0, -0.07], seat: 0.5 } }, solids: { bench: [[-0.3, 0, -0.3], [0.3, 0.9, 0.3]] } });
    expect(Math.abs(turnOf(s.marks.bench.face - 180))).toBeLessThan(1);
  });

  it("stops in front of the chair, turns its back to it standing, and only then sits down onto it", () => {
    const scene = direct({ stage: seats(), length: 200, cast: { ana: { at: "door", beats: [{ at: 4, go: "seat" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    const seat = seats().marks.seat.pos;
    // Find the frame it arrives: where it stops moving in front of the seat.
    let arrive = 4;
    while (arrive < 199 && pathAt(scene.actor("ana", arrive)!.path, arrive)[0] > pathAt(scene.actor("ana", arrive + 1)!.path, arrive + 1)[0] + 1e-6) arrive++;
    const stop = scene.where("ana", arrive)!;
    // In front of the chair (the chair faces +x), out of its solid.
    expect(stop[0]).toBeGreaterThan(seat[0] + 0.25);
    // It came walking towards -x and ends facing +x, the chair's way, before it is seated.
    expect(Math.abs(turnOf(yawAt(scene, "ana", arrive) - -90))).toBeLessThan(25);
    expect(Math.abs(turnOf(yawAt(scene, "ana", arrive + 10) - 90))).toBeLessThan(2);
    // Then it goes back onto the seat while it sits, and is on it.
    const end = scene.where("ana", arrive + 30)!;
    expect(Math.hypot(end[0] - seat[0], end[2] - seat[2])).toBeLessThan(0.01);
    expect(scene.actor("ana", arrive + 30)!.seatAt).toEqual([seat[0], 0.45, seat[2]]);
    // Its body never turns while it is seated: from the moment it starts to sit, it faces the chair's way.
    for (let f = arrive + 10; f < 200; f += 5) expect(Math.abs(turnOf(yawAt(scene, "ana", f) - 90)), `frame ${f}`).toBeLessThan(2);
  });

  it("keeps a sitter's body to the chair's front when it looks or is turned elsewhere; only the head goes", () => {
    const scene = direct({
      stage: seats(),
      length: 200,
      cast: { ana: { at: "seat", look: "lamp", beats: [{ at: 40, look: "bob", turn: "bob" }, { at: 90, look: "camera" }] }, bob: { at: "side" } },
      camera: [{ at: 0, on: ["ana", "bob"], size: "wide" }],
    });
    for (const f of [0, 20, 50, 100, 150]) expect(Math.abs(turnOf(yawAt(scene, "ana", f) - 90)), `frame ${f}`).toBeLessThan(1);
  });

  it("does a standing gesture or way to stand with its upper body only while seated, and stays seated", () => {
    const scene = direct({
      stage: seats(),
      length: 300,
      cast: { ana: { at: "seat", beats: [{ at: 20, do: "think" }, { at: 80, do: "point" }, { at: 160, do: "shrug" }, { at: 220, do: "hide" }] } },
      camera: [{ at: 0, on: "ana", size: "wide" }],
    });
    for (let f = 0; f < 300; f += 10) expect(seatedAt(scene, "ana", f), `frame ${f}`).toBe(true);
    // Its arms still do the gesture.
    const think = scene.actor("ana", 40)!.pose.find((k: { at: number }) => k.at === 20)!.pose as { armR: { bend: number } };
    expect(think.armR.bend).toBeGreaterThan(90);
  });
});

describe("getting up from a chair", () => {
  const seats = () => {
    const c = chair([0, 0], 90);
    return stage({ marks: { seat: c.mark, far: [3, 2] }, solids: { chair: c.solid } });
  };
  const turnOf = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

  it("stands while its hips go forward to the chair's front, and only then walks off", () => {
    const st = seats();
    const scene = direct({ stage: st, length: 200, cast: { ana: { at: "seat", beats: [{ at: 40, go: "far" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    // Walked there first, sat, then gets up: the case a later pass sent back into the seat.
    const after = direct({ stage: st, length: 400, cast: { ana: { at: "far", beats: [{ at: 4, go: "seat" }, { at: 200, go: "far" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    for (let f = 1; f < 400; f++) {
      const [a, b] = [after.where("ana", f - 1)!, after.where("ana", f)!];
      expect(Math.hypot(b[0] - a[0], b[2] - a[2]), `frame ${f}`).toBeLessThan(0.08);
    }
    const seat = st.marks.seat.pos;
    expect(scene.where("ana", 39)).toEqual(seat);
    // Twelve frames to get up: going forward (+x, the chair's way), out of the chair's solid at the end.
    const up = scene.where("ana", 52)!;
    expect(up[0]).toBeGreaterThan(st.solids.chair.max[0]);
    expect(Math.abs(up[2] - seat[2])).toBeLessThan(0.01);
    // Facing the chair's way while it gets up.
    for (const f of [40, 45, 50]) expect(Math.abs(turnOf((scene.actor("ana", f)!.yaw as number) - 90)), `frame ${f}`).toBeLessThan(1);
    // No jump anywhere: the walk starts where getting up left it (a later pass once sent it back to the seat).
    for (let f = 1; f < 200; f++) {
      const [a, b] = [scene.where("ana", f - 1)!, scene.where("ana", f)!];
      expect(Math.hypot(b[0] - a[0], b[2] - a[2]), `frame ${f}`).toBeLessThan(0.08);
    }
    // Never inside the chair once it is up and walking.
    const { min, max } = st.solids.chair;
    for (let f = 52; f < 200; f += 2) {
      const p = scene.where("ana", f)!;
      expect(p[0] > min[0] && p[0] < max[0] && p[2] > min[2] && p[2] < max[2], `frame ${f}`).toBe(false);
    }
  });

  it("`do: \"stand\"` gets it up to the chair's front too, not standing in the chair", () => {
    const st = seats();
    const scene = direct({ stage: st, length: 120, cast: { ana: { at: "seat", beats: [{ at: 30, do: "stand" }] } }, camera: [{ at: 0, on: "ana", size: "wide" }] });
    expect(scene.where("ana", 100)![0]).toBeGreaterThan(st.solids.chair.max[0]);
  });
});

describe("crouching", () => {
  it("the crouch pose squats: hips down, so it doesn't read as standing", async () => {
    const { POSES, mixPose } = await kit("poses");
    expect(POSES.crouch.squat).toBeGreaterThan(0.7);
    expect(mixPose(POSES.stand, POSES.crouch, 0.5).squat).toBeCloseTo(POSES.crouch.squat / 2, 2);
    expect(mixPose(POSES.stand, POSES.point, 0.5).squat).toBeUndefined();
  });
});

describe("a model's parts", () => {
  it("move, turn and hide by name, in metres of the model's place, and go back when left out", async () => {
    const THREE = await import("three");
    const { partsAtRest, poseParts } = await kit("modelParts");
    // A model scaled to half its size (as `length` does), with a piece inside a group.
    const holder = new THREE.Group();
    holder.scale.setScalar(0.5);
    const board = new THREE.Group();
    board.name = "Board";
    board.position.set(0, 2, 0);
    const pawn = new THREE.Mesh();
    pawn.name = "pawn_white_01";
    pawn.position.set(1, 0, 0);
    board.add(pawn);
    holder.add(board);
    const rest = partsAtRest(holder);
    const world = () => {
      holder.updateMatrixWorld(true);
      return pawn.getWorldPosition(new THREE.Vector3()).toArray().map((v: number) => Math.round(v * 1000) / 1000);
    };
    expect(world()).toEqual([0.5, 1, 0]);
    poseParts(rest, { pawn: { move: [0, 0.3, -0.2], turn: 90, hide: false } });
    expect(world()).toEqual([0.5, 1.3, -0.2]);
    const yaw = new THREE.Euler().setFromQuaternion(pawn.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y;
    expect(Math.round((yaw * 180) / Math.PI)).toBe(90);
    poseParts(rest, { pawn_white_01: { hide: true } });
    expect(pawn.visible).toBe(false);
    poseParts(rest, undefined);
    expect(world()).toEqual([0.5, 1, 0]);
    expect(pawn.visible).toBe(true);
    expect(() => poseParts(rest, { king: {} })).toThrow(/no part "king".*Board, pawn_white_01/);
  });
});
