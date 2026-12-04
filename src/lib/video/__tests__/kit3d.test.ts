import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { kitAlias } from "../../../../src-tauri/resources/video-template/nyxs/bundle.mjs";
import {
  SOFTWARE,
  candidates,
  configuredGl,
  graphicsFor,
  isGraphicsError,
  isSoftware,
  pickGraphics,
  usesWebGL,
  withGraphics,
} from "../../../../src-tauri/resources/video-template/nyxs/graphics.mjs";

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
const { cameraAt, frameOn } = await kit("camera");
const { LIGHTS, lightAt, shadowStand, sunDirection } = await kit("light");
const { pathAt, pathDistance } = await kit("math");
const { traceOutline } = await kit("card");
const { BONE, PALM, headDistance, rigOf } = await kit("rig");
const { EXPRESSIONS, POSES, blinkAt, mixPose, walkPose } = await kit("poses");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-kit3d-"));
afterAll(() => fs.rmSync(temp, { recursive: true, force: true }));
const project = (name: string, files: Record<string, string>) => {
  const dir = path.join(temp, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
};

describe("which projects draw in 3D", () => {
  it("looks at the code, not at media or packages", () => {
    expect(usesWebGL(project("kit", { "scenes/A.tsx": 'import { World } from "@nyxs/3d";' }))).toBe(true);
    expect(usesWebGL(project("three", { "scenes/deep/B.ts": "import * as THREE from 'three';" }))).toBe(true);
    expect(usesWebGL(project("raw", { "scenes/C.tsx": 'canvas.getContext("webgl2")' }))).toBe(true);
    expect(usesWebGL(project("flat", { "scenes/D.tsx": 'import { AbsoluteFill } from "remotion"; // three dots', "node_modules/x/i.js": 'import "x" from "three"' }))).toBe(false);
    expect(usesWebGL(path.join(temp, "missing"))).toBe(false);
  });

  const card = { pick: async () => ({ gl: "angle", device: "NVIDIA RTX" }), executable: async () => "chrome" };
  const noCard = { pick: async () => ({ gl: SOFTWARE, device: null }), executable: async () => "chrome" };
  const ask = (dir: string, more: object) => graphicsFor({ renderer: null, runtimeDir: temp, projectDir: dir, light: true, ...more });

  it("draws every project on the card, and a 2D one as before without it", async () => {
    const flat = project("flat2", { "scenes/D.tsx": "export const D = () => null;" });
    const solid = project("solid", { "scenes/E.tsx": 'import { World } from "@nyxs/3d";' });
    for (const dir of [flat, solid]) {
      const g = await ask(dir, card);
      expect(g.options.chromiumOptions).toEqual({ gl: "angle" });
      expect(g.hardware).toBe(true);
      expect(g.concurrency(6)).toBe(4);
    }
    const g = await ask(flat, noCard);
    expect(g.options).toEqual({});
    expect(g.concurrency(7)).toBe(7);
    expect((await ask(solid, noCard)).options.chromiumOptions).toEqual({ gl: SOFTWARE });
  });

  it("asks less of the card when it fails while drawing, then goes on in software, and says so", async () => {
    const solid = project("solid2", { "scenes/E.tsx": 'import { World } from "@nyxs/3d";' });
    const request = { renderer: null, runtimeDir: temp, projectDir: solid, light: true, ...card };
    const told: string[] = [];
    const tries: unknown[] = [];
    const result = await withGraphics(
      request,
      async (g: { hardware: boolean; effort: string; concurrency: (n: number) => number; options: { envVariables?: unknown } }) => {
        tries.push([g.effort, g.concurrency(6), g.options.envVariables]);
        if (g.hardware) throw new Error("The WebGL context was lost.");
        return "drawn";
      },
      (code: string) => told.push(code),
    );
    expect(result).toBe("drawn");
    expect(tries).toEqual([["full", 4, undefined], ["onePage", 1, undefined], ["plain", 1, { NYXS_PLAIN_DRAW: "1" }], ["software", 2, undefined]]);
    expect(told).toEqual(["graphicsOnePage", "graphicsPlain", "graphicsFailed"]);
    // It stops at the first thing that works, and a flat project has no 3D to draw plainer.
    told.length = 0;
    let left = 1;
    await withGraphics(request, async () => { if (left-- > 0) throw new Error("The graphics card is out of video memory."); }, (code: string) => told.push(code));
    expect(told).toEqual(["graphicsOnePage"]);
    told.length = 0;
    left = 2;
    const flat = project("flat3", { "scenes/D.tsx": "export const D = () => null;" });
    await withGraphics({ ...request, projectDir: flat }, async () => { if (left-- > 0) throw new Error("GPU process gone"); }, (code: string) => told.push(code));
    expect(told).toEqual(["graphicsOnePage", "graphicsFailed"]);
    // A mistake in the scene isn't the card's: it isn't drawn twice.
    tries.length = 0;
    await expect(withGraphics(request, async (g: { hardware: boolean }) => { tries.push(g.hardware); throw new Error("x is not defined"); })).rejects.toThrow("not defined");
    expect(tries).toEqual([true]);
    told.length = 0;
    await withGraphics({ ...request, ...noCard }, async () => "ok", (code: string) => told.push(code));
    expect(told).toEqual(["graphicsCpu"]);
    expect(isGraphicsError(new Error("Error creating WebGL context."))).toBe(true);
    expect(isGraphicsError(new Error("Could not load scene"))).toBe(false);
  });

  it("keeps an adopted project's own driver", async () => {
    const own = project("own", { "remotion.config.ts": 'Config.setChromiumOpenGlRenderer("vulkan");', "src/A.tsx": 'import { ThreeCanvas } from "@remotion/three";' });
    expect(configuredGl(own)).toBe("vulkan");
    const g = await graphicsFor({ renderer: null, runtimeDir: temp, projectDir: own, light: false });
    expect(g.options.chromiumOptions).toEqual({ gl: "vulkan" });
  });
});

describe("the graphics driver", () => {
  const pick = (name: string, run: unknown, more: object = {}) => {
    const runtimeDir = path.join(temp, `rt-${name}`);
    fs.mkdirSync(runtimeDir, { recursive: true });
    return pickGraphics({ executable: "chrome", runtimeDir, platform: "win32", run, now: 1000, ...more });
  };

  it("uses the card when it draws, and software when it doesn't or won't start", async () => {
    expect(await pick("gpu", async () => "ANGLE (NVIDIA GeForce)")).toEqual({ gl: "angle", device: "ANGLE (NVIDIA GeForce)" });
    expect(await pick("soft", async () => "ANGLE (Google, SwiftShader)")).toEqual({ gl: SOFTWARE, device: null });
    expect(await pick("none", async () => null)).toEqual({ gl: SOFTWARE, device: null });
    expect(
      await pick("crash", async () => {
        throw new Error("exited");
      }),
    ).toEqual({ gl: SOFTWARE, device: null });
    expect(isSoftware("Microsoft Basic Render Driver")).toBe(true);
  });

  it("tries Linux's second driver when the first fails", async () => {
    expect(candidates("linux").map((c: { gl: string }) => c.gl)).toEqual(["angle-egl", "angle"]);
    const run = async (_exe: string, flags: string[]) => (flags.includes("--use-angle=gl-egl") ? null : "Mesa Intel UHD");
    expect((await pick("linux", run, { platform: "linux" })).gl).toBe("angle");
  });

  it("remembers the answer for half a day", async () => {
    let asked = 0;
    const run = async () => `Card ${++asked}`;
    await pick("cache", run);
    expect((await pick("cache", run, { now: 2000 })).device).toBe("Card 1");
    expect((await pick("cache", run, { now: 1000 + 13 * 3600 * 1000 })).device).toBe("Card 2");
    // "No card" is asked again soon: it may have been a busy moment.
    expect((await pick("busy", async () => null)).device).toBe(null);
    expect((await pick("busy", async () => "Card", { now: 2000 })).device).toBe(null);
    expect((await pick("busy", async () => "Card", { now: 1000 + 11 * 60 * 1000 })).device).toBe("Card");
  });
});

describe("the kit's packages", () => {
  it("resolves @nyxs/3d everywhere and never replaces an adopted project's own three", () => {
    expect(fs.existsSync(kitAlias(true)["@nyxs/3d$"])).toBe(true);
    expect(Object.keys(kitAlias(false))).toEqual(["@nyxs/3d$"]);
  });
});

describe("the camera", () => {
  const keys = [
    { at: 0, pos: [0, 1, 10], look: [0, 1, 0] },
    { at: 30, pos: [0, 1, 4], look: [0, 1, 0], over: 20 },
  ];

  it("holds, glides from its key and arrives", () => {
    expect(cameraAt(keys, 0).pos[2]).toBeCloseTo(10);
    expect(cameraAt(keys, 40).pos[2]).toBeLessThan(cameraAt(keys, 32).pos[2]);
    expect(cameraAt(keys, 50).pos[2]).toBeCloseTo(4, 0);
    expect(cameraAt(keys, 37)).toEqual(cameraAt(keys, 37));
  });

  it("never jumps between two frames of a move", () => {
    for (let f = 1; f < 80; f++) expect(Math.abs(cameraAt(keys, f).pos[2] - cameraAt(keys, f - 1).pos[2])).toBeLessThan(0.8);
  });

  it("cuts with over 0 and shakes only during the hit", () => {
    expect(cameraAt([keys[0], { ...keys[1], over: 0 }], 30).pos[2]).toBeCloseTo(4);
    const still = cameraAt(keys, 5);
    expect(cameraAt(keys, 5, [{ at: 5 }]).pos).not.toEqual(still.pos);
    expect(cameraAt(keys, 20, [{ at: 5 }])).toEqual(cameraAt(keys, 20));
  });

  it("frames a size at a share of the height", () => {
    const [, , z] = frameOn([0, 1, 0], { size: 2, fill: 0.5, fov: 34 });
    expect(2 * z * Math.tan((34 * Math.PI) / 360)).toBeCloseTo(4);
  });
});

describe("a character's long shadow", () => {
  type L = { sunAzimuth: number; sunElevation: number; shadowLength: number };
  /** Where the real sun throws the top of the figure that casts it. */
  const thrown = (l: L) => {
    const { up } = shadowStand(l);
    const [x, y, z] = sunDirection(l);
    return [up[0] - (x / y) * up[1], up[2] - (z / y) * up[1]];
  };

  it("falls where it was drawn to fall, from the feet, and no longer than its light allows", () => {
    for (const l of Object.values(LIGHTS) as L[]) {
      const at = thrown(l);
      expect(Math.hypot(at[0], at[1])).toBeCloseTo(shadowStand(l).length, 4);
      expect(shadowStand(l).length).toBeLessThanOrEqual(l.shadowLength + 1e-6);
      // Its width lies across it, so the outline isn't sheared.
      const { right } = shadowStand(l);
      expect(Math.abs(right[0] * at[0] + right[2] * at[1])).toBeLessThan(1e-6);
    }
  });

  it("is long outside, short indoors and none under clouds", () => {
    const long = (n: string) => shadowStand(LIGHTS[n]).length;
    expect(long("sunset")).toBeGreaterThan(long("day"));
    expect(long("indoor")).toBeLessThan(long("day") * 0.6);
    expect(long("overcast")).toBe(0);
    for (const n of ["day", "morning", "sunset", "night"]) expect(long(n)).toBeGreaterThan(0.8);
  });

  it("moves smoothly while the light changes and for any sun", () => {
    const plan = [{ at: 0, light: "day" }, { at: 10, light: "sunset", over: 60 }, { at: 80, light: "night", over: 60 }, { at: 150, light: "overcast", over: 40 }, { at: 200, light: "indoor", over: 40 }];
    let last = thrown(lightAt(plan, 0));
    for (let f = 1; f < 260; f++) {
      const now = thrown(lightAt(plan, f));
      expect(Math.hypot(now[0] - last[0], now[1] - last[1]), `frame ${f}`).toBeLessThan(0.12);
      last = now;
    }
    for (let az = 0; az < 360; az += 5) {
      for (const el of [1, 5, 20, 45, 80, 90]) {
        const s = shadowStand({ sunAzimuth: az, sunElevation: el, shadowLength: 1.6 });
        for (const v of [...s.right, ...s.up, s.length]) expect(Number.isFinite(v), `${az} ${el}`).toBe(true);
      }
    }
  });
});

describe("light, walking and faces", () => {
  it("changes from one light to the next and is never mixed outside the change", () => {
    const plan = [{ at: 0, light: "day" }, { at: 100, light: "night", over: 40 }];
    expect(lightAt(plan, 50)).toEqual(LIGHTS.day);
    expect(lightAt(plan, 140).stars).toBeCloseTo(1);
    const mid = lightAt(plan, 120).stars;
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    for (const l of Object.values(LIGHTS)) expect(Math.hypot(...sunDirection(l))).toBeCloseTo(1);
  });

  it("measures the metres walked, so steps follow the ground", () => {
    const walk = [{ at: 0, pos: [0, 0, 0] }, { at: 60, pos: [3, 0, 4] }];
    expect(pathAt(walk, -5)).toEqual([0, 0, 0]);
    expect(pathAt(walk, 90)).toEqual([3, 0, 4]);
    expect(pathDistance(walk, 60)).toBeCloseTo(5);
    for (let f = 1; f <= 60; f++) expect(pathDistance(walk, f)).toBeGreaterThanOrEqual(pathDistance(walk, f - 1));
  });

  it("walks in a loop and blends poses to the end", () => {
    expect(walkPose(0).legL.swing).toBeCloseTo(walkPose(1).legL.swing);
    expect(mixPose(POSES.stand, POSES.cheer, 0)).toEqual(POSES.stand);
    expect(mixPose(POSES.stand, POSES.cheer, 1)).toEqual(POSES.cheer);
    expect(Object.keys(EXPRESSIONS).length).toBeGreaterThan(12);
  });

  it("turns a walk into a run little by little, and swings a run's arms evenly from every angle", () => {
    const build = { outfit: "tee", hair: "short", hat: "none", wide: 1, headSize: 1 };
    const hands = (phase: number, energy: number, turn: number) => {
      const r = rigOf(build, walkPose(phase, energy), turn);
      return [r.armL.grip, r.armR.grip];
    };
    const travel = (a: { x: number; y: number }[], b: { x: number; y: number }[]) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
    for (const turn of [-1, -0.5, 0, 0.2, 0.5, 1]) {
      for (let e = 1.1; e < 1.7; e += 0.02) expect(travel(hands(0.2, e, turn), hands(0.2, e + 0.02, turn)), `${e} ${turn}`).toBeLessThan(26);
      // Eleven frames a cycle, as a fast runner's: no frame takes the hand much further than the others.
      const steps = Array.from({ length: 11 }, (_, i) => travel(hands(i / 11, 1.7, turn), hands((i + 1) / 11, 1.7, turn)));
      expect(Math.max(...steps), `${turn}`).toBeLessThan(120);
      // The hands move even seen from the front.
      expect(Math.max(...steps), `${turn}`).toBeGreaterThan(30);
    }
  });

  it("blinks now and then, the same on every run and not all at once", () => {
    const blinks = (seed: number) => Array.from({ length: 300 }, (_, f) => blinkAt(f, seed));
    const closed = blinks(1).filter((v) => v < 1).length;
    expect(closed).toBeGreaterThan(4);
    expect(closed).toBeLessThan(80);
    expect(blinks(1)).toEqual(blinks(1));
    expect(blinks(1)).not.toEqual(blinks(2));
  });
});

describe("the cut edge of a card", () => {
  // A 6×6 square in a 10×10 drawing, with a 2×2 hole.
  const square = (x: number, y: number) => (x >= 2 && x < 8 && y >= 2 && y < 8 && !(x >= 4 && x < 6 && y >= 4 && y < 6) ? 1 : 0);
  const segments = () => {
    const pts: number[] = traceOutline(square, 10, 10);
    return Array.from({ length: pts.length / 4 }, (_, i) => pts.slice(i * 4, i * 4 + 4));
  };

  it("closes around the drawing and its holes, always turning the same way", () => {
    const ends = new Map<string, number>();
    for (const [x0, y0, x1, y1] of segments()) {
      for (const [k, d] of [[`${x0.toFixed(5)},${y0.toFixed(5)}`, 1], [`${x1.toFixed(5)},${y1.toFixed(5)}`, -1]] as const) ends.set(k, (ends.get(k) ?? 0) + d);
    }
    // Every point is left as many times as it is reached.
    expect([...ends.values()].every((n) => n === 0)).toBe(true);
    const area = segments().reduce((a, [x0, y0, x1, y1]) => a + (x0 * y1 - x1 * y0) / 2, 0);
    expect(Math.abs(area)).toBeCloseTo(0.32, 1);
  });

  it("has no outline when there is nothing drawn, and closes at the border when it is full", () => {
    expect(traceOutline(() => 0, 4, 4)).toEqual([]);
    expect(traceOutline(() => 1, 4, 4).length).toBeGreaterThan(16);
  });
});

describe("a character's arms, every pose at every angle", () => {
  type P = { x: number; y: number };
  type Arm = { k: number; shoulder: P; elbow: P; grip: P; over: boolean };
  type Rig = { tw: number; shoulderHalf: number; ty: number; neck: P; H: number; armL: Arm; armR: Arm; face: Record<"mouth" | "chin" | "eyeL" | "eyeR", P> };
  const BUILDS: Record<string, object> = {
    girl: { outfit: "dress", hair: "curly", hat: "none", wide: 0.82, headSize: 1.16 },
    adult: { outfit: "overalls", hair: "short", hat: "cap", wide: 1.08, headSize: 0.92 },
    old: { outfit: "dress", hair: "bun", hat: "none", wide: 1.02, headSize: 0.9 },
    coat: { outfit: "coat", hair: "short", hat: "none", wide: 1.34, headSize: 0.92 },
    robe: { outfit: "robe", hair: "long", hat: "none", wide: 0.9, headSize: 1 },
  };
  const poses: Record<string, object> = { ...POSES, walk: walkPose(0.2), run: walkPose(0.2, 1.7) };
  const turns = Array.from({ length: 41 }, (_, i) => -1 + i * 0.05);
  const far = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
  const toBone = (p: P, a: P, b: P) => {
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (far(a, b) ** 2 || 1)));
    return far(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  };
  const all = (check: (r: Rig, a: Arm, pose: string, id: string, build: object) => void) => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const [pose, p] of Object.entries(poses)) {
        for (const t of turns) {
          const r: Rig = rigOf(build, p, t);
          for (const a of [r.armL, r.armR]) check(r, a, pose, `${b} ${pose} ${t.toFixed(2)} ${a.k}`, build);
        }
      }
    }
  };
  const TO_FACE = ["think", "facepalm", "hide"];

  it("grow from the torso, under the head, and never stretch", () => {
    all((r, a, _pose, id) => {
      expect(Math.abs(a.shoulder.x - 380), id).toBeLessThanOrEqual(r.shoulderHalf);
      expect(a.shoulder.y, id).toBeGreaterThan(r.neck.y);
      expect(a.shoulder.y, id).toBeLessThan(r.ty + 90);
      expect(far(a.shoulder, a.elbow), id).toBeLessThan(BONE + 1);
      expect(far(a.elbow, a.grip), id).toBeLessThan(BONE + PALM + 1);
      expect(far(a.elbow, a.grip), id).toBeGreaterThan(30);
    });
  });

  it("stay off the face unless the pose goes there, and then cover only what it asks for", () => {
    all((r, a, pose, id, build) => {
      // A facepalm is done with the arm nearer to the camera; it changes hands just past the front.
      const t = Number(id.split(" ")[2]);
      const changing = pose === "facepalm" && t > 0.01 && t < 0.13;
      if (changing) return;
      const own = pose === "facepalm" && t > 0 ? -1 : 1;
      expect(a.over, id).toBe(TO_FACE.includes(pose) && (pose === "hide" || a.k === own));
      if (!a.over && !TO_FACE.includes(pose)) expect(headDistance(r, build, a.grip), id).toBeGreaterThan(0.97);
      if (!a.over) return;
      const eyes = Math.min(toBone(r.face.eyeL, a.elbow, a.grip), toBone(r.face.eyeR, a.elbow, a.grip));
      if (pose === "think") expect(Math.min(toBone(r.face.mouth, a.elbow, a.grip), toBone(r.face.mouth, a.shoulder, a.elbow)), id).toBeGreaterThan(38);
      if (pose !== "facepalm") expect(eyes, id).toBeGreaterThan(55);
      if (pose === "facepalm") {
        expect(eyes, id).toBeLessThan(50);
        // The mouth stays free and the elbow hangs, out from the face.
        expect(toBone(r.face.mouth, a.elbow, a.grip), id).toBeGreaterThan(30);
        expect(a.elbow.y, id).toBeGreaterThan(a.grip.y + 50);
      }
      if (pose === "hide") expect(far(r.face.mouth, a.grip), id).toBeLessThan(75);
      if (pose === "think") expect(far(r.face.chin, a.grip), id).toBeLessThan(70);
    });
  });

  it("point and carry from the chest, not from the chin, and leave the hips readable", () => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const t of [-1, -0.6, 0.6, 1]) {
        const at = (pose: string): Rig => rigOf(build, poses[pose], t);
        const side = Math.sign(t);
        const near = (r: Rig) => (side > 0 ? r.armL : r.armR);
        const id = `${b} ${t}`;
        // The shoulder, with its width, is below the chin.
        for (const pose of ["point", "carry"]) expect(near(at(pose)).shoulder.y - 23, `${id} ${pose}`).toBeGreaterThan(at(pose).neck.y + 24);
        for (const a of [at("carry").armL, at("carry").armR]) expect(a.grip.y, id).toBeGreaterThan(at("carry").neck.y + 90);
        const hips = at("hips");
        // The near hand rests on its own side and its elbow sticks out behind.
        expect(Math.abs(near(hips).grip.x - 380), id).toBeLessThan(hips.tw * 0.42);
        expect((near(hips).elbow.x - near(hips).grip.x) * side, id).toBeLessThan(-40);
        expect(near(hips).grip.y, id).toBeGreaterThan(hips.neck.y + 110);
      }
    }
  });

  it("turn and change pose without a jump", () => {
    const points = (r: Rig) => [r.armL, r.armR].flatMap((a) => [a.shoulder, a.elbow, a.grip]);
    // Where a step is big, it is halved again and again: a real jump stays, a fast move goes away.
    const jump = (at: (u: number) => P[], i: number, from: number, to: number) => {
      let [lo, hi] = [from, to];
      for (let n = 0; n < 14; n++) {
        const mid = (lo + hi) / 2;
        if (far(at(lo)[i], at(mid)[i]) > far(at(mid)[i], at(hi)[i])) hi = mid;
        else lo = mid;
      }
      return far(at(lo)[i], at(hi)[i]);
    };
    const smooth = (at: (u: number) => P[], steps: number, limit: number, id: string) => {
      for (let n = 1; n <= steps; n++) {
        const a = at((n - 1) / steps);
        const b = at(n / steps);
        a.forEach((p, i) => {
          if (far(p, b[i]) > limit) expect(jump(at, i, (n - 1) / steps, n / steps), `${id} at ${n / steps} point ${i}`).toBeLessThan(6);
        });
      }
    };
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const [pose, p] of Object.entries(poses)) smooth((u) => points(rigOf(build, p, -1 + 2 * u)), 200, 10, `${b} ${pose} turning`);
    }
    for (const t of [-1, -0.6, -0.15, 0, 0.35, 1]) {
      for (const a of ["stand", "point", "cheer", "think", "hips", "crossed", "carry", "hide", "facepalm", "walk"]) {
        for (const b of Object.keys(poses)) smooth((u) => points(rigOf(BUILDS.girl, mixPose(poses[a], poses[b], u), t)), 40, 30, `${a} to ${b} at ${t}`);
      }
    }
  });

  it("take a held thing where it goes", () => {
    for (const build of Object.values(BUILDS)) {
      for (const t of turns) {
        const r: Rig = rigOf(build, POSES.stand, t, false, { R: (x: Rig) => ({ target: { x: x.face.chin.x + 30, y: x.face.chin.y + 12 }, weight: 1, over: true }) });
        expect(far(r.armR.grip, { x: r.face.chin.x + 30, y: r.face.chin.y + 12 })).toBeLessThan(32);
        expect(r.armR.over).toBe(true);
        expect(r.armL.over).toBe(false);
      }
    }
  });
});

describe("the kit's code", () => {
  it("is a pure function of the frame: no clock, no chance, no CSS motion", () => {
    const dir = path.resolve("src-tauri/resources/video-template/nyxs/kit3d");
    for (const f of fs.readdirSync(dir)) {
      const code = fs.readFileSync(path.join(dir, f), "utf8");
      expect(code, f).not.toMatch(/Math\.random|Date\.now|performance\.now|setTimeout|setInterval|state\.clock|getElapsedTime|@keyframes|transition:/);
    }
  });
});
