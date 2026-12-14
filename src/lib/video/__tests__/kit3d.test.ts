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
  isTimeout,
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
const { flashAt, flashed } = await kit("lightning");
const { LIGHTS, lightAt, resolveLight, shadowStand, sunDirection } = await kit("light");
const { pathAt, pathDistance } = await kit("math");
const { seenWindow, traceOutline } = await kit("card");
const THREE = await import("three");
const { BONE, FLOOR, PALM, SIT_UNDER, headDistance, rigOf } = await kit("rig");
const { SHUTTER, SHUTTER_GAP, shutterWidths } = await kit("facade");
const { heldDrink, heldSheet } = await kit("held");
const { gripOf } = await kit("grip");
const { windAt, windOf } = await kit("wind");
const { bonesOf, gaitAt, strideOf: animalStride, LEGS } = await kit("animals/motion");
const { skinOf } = await kit("animals/mesh");
const { buildLegs, layTail, poseLegs, settleBody } = await kit("animals/legs");
const birdSteps = await kit("animals/steps");
const { SPECIES } = await kit("animals/species");
const { puppetRig } = await kit("puppet");
const { EXPRESSIONS, POSES, blinkAt, handOf, mixPose, strideOf, walkPose } = await kit("poses");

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
    // Neither the card failing nor the encoder: a frame that wasn't ready in time.
    const late = new Error('A delayRender() "Loading fonts" was called but not cleared after 58000ms. See https://remotion.dev/docs/timeout for help.');
    expect(isGraphicsError(late)).toBe(false);
    expect(isTimeout(late)).toBe(true);
    expect(isTimeout(new Error("Error creating WebGL context."))).toBe(false);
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

  it("steps without sliding: a foot on the ground goes back as fast as the body goes ahead", () => {
    for (const energy of [0.8, 1, 1.1, 1.4, 1.7]) {
      const stride = strideOf(energy) * 900;
      for (const leg of ["legL", "legR"]) {
        let onGround = 0;
        for (let i = 0; i < 400; i++) {
          const a = walkPose(i / 400, energy)[leg].foot;
          const b = walkPose((i + 1) / 400, energy)[leg].foot;
          // Going back, it is the one on the ground.
          if (b.x >= a.x) continue;
          onGround++;
          // It may turn on its toes, but it never slips.
          expect(Math.abs(a.x - b.x - stride / 400), `${energy} ${leg} ${i}`).toBeLessThan(0.02 * stride / 400 + 0.01);
        }
        // Walking, one foot at least is always down; running, there are moments in the air.
        expect(onGround / 400).toBeGreaterThan(energy > 1.5 ? 0.3 : 0.45);
        if (energy > 1.5) expect(onGround / 400).toBeLessThan(0.48);
      }
    }
    // It lands on its heel and leaves from its toes, and never jumps between two frames.
    expect(walkPose(0, 1).legR.foot.tilt).toBeLessThan(-10);
    expect(walkPose(0.58, 1).legR.foot.tilt).toBeGreaterThan(20);
    for (const energy of [0.8, 1, 1.7]) {
      for (let i = 0; i < 200; i++) {
        const a = walkPose(i / 200, energy);
        const b = walkPose(((i + 1) / 200) % 1, energy);
        for (const leg of ["legL", "legR"]) {
          expect(Math.hypot(a[leg].foot.x - b[leg].foot.x, a[leg].foot.y - b[leg].foot.y), `${energy} ${i}`).toBeLessThan(9);
          expect(Math.abs(a[leg].foot.tilt - b[leg].foot.tilt), `${energy} ${i}`).toBeLessThan(9);
        }
        expect(Math.abs(a.bob - b.bob)).toBeLessThan(0.01);
      }
    }
    // A leg never has to be longer than it is.
    for (let i = 0; i < 100; i++) {
      const p = walkPose(i / 100, 1);
      for (const f of [p.legL.foot, p.legR.foot]) expect(Math.hypot(f.x, 210 + p.bob * 300 - f.y), `${i}`).toBeLessThan(226);
    }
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

describe("a house's front", () => {
  // Two shutters in one plane flickered in shed-dulwich (2026-12-06): the middle window's upper-floor shutters
  // lay on its neighbours', and the GPU drew one and the other by turns.
  const spans = (row: { x: number; half: number; shutters?: boolean }[], wallHalf: number) =>
    shutterWidths(row, wallHalf).flatMap(([l, r]: [number, number], i: number) => {
      const o = row[i];
      if (o.shutters === false) return [[o.x - o.half, o.x + o.half]];
      const glass = [[o.x - o.half - SHUTTER_GAP, o.x + o.half + SHUTTER_GAP]];
      if (l) glass.push(Object.assign([o.x - o.half - SHUTTER_GAP - l, o.x - o.half - SHUTTER_GAP], { shutter: true }));
      if (r) glass.push(Object.assign([o.x + o.half + SHUTTER_GAP, o.x + o.half + SHUTTER_GAP + r], { shutter: true }));
      return glass;
    });
  it("gives every shutter its own room on the wall, for every width the kit builds", () => {
    for (let w = 3; w <= 8; w += 0.2) {
      const cols = w > 4 ? [-1, 1] : [-1];
      for (const row of [[...cols.map((k) => ({ x: k * w * 0.32, half: 0.39 })), { x: 0, half: 0.64, shutters: false }], [...cols, 0].map((k) => ({ x: k * w * 0.32, half: 0.39 }))]) {
        // A narrow house's window frame may touch the door's (they are not in one plane); a shutter touches nothing.
        const all = spans(row, w / 2);
        const shutters = all.filter((x: number[] & { shutter?: boolean }) => x.shutter);
        for (const sh of shutters) {
          for (const o of all) if (o !== sh) expect(sh[1] <= o[0] + 1e-9 || sh[0] >= o[1] - 1e-9, `width ${w.toFixed(1)}: ${sh} on ${o}`).toBe(true);
          expect(Math.max(-sh[0], sh[1]), `width ${w.toFixed(1)}`).toBeLessThanOrEqual(w / 2);
        }
      }
    }
    expect(shutterWidths([{ x: 0, half: 0.39 }], 3)).toEqual([[SHUTTER, SHUTTER]]);
  });
});

describe("someone sitting", () => {
  it("is as high under as the kit lifts a sitter onto a chair", () => {
    const r = rigOf({ outfit: "tee", hair: "tuft", hat: "none", wide: 1, headSize: 1 }, POSES.sit, 0);
    expect(r.hipY - 10 + 28 + SIT_UNDER).toBe(FLOOR);
  });
  it("wears a long coat down to the lap, not to the floor, so it doesn't look knelt", () => {
    const coat = { outfit: "coat", hair: "tuft", hat: "none", wide: 1, headSize: 1 };
    expect(rigOf(coat, POSES.sit, 0.8).by).toBeLessThan(rigOf(coat, POSES.sit, 0.8).hipY + 60);
    expect(rigOf(coat, POSES.stand, 0).by).toBeGreaterThan(rigOf(coat, POSES.stand, 0).hipY + 100);
  });
});

describe("the part of a card the editor draws", () => {
  // A close-up sent the whole card every frame, 21 MB at 840 px, for a picture that shows the head
  // (shed-dulwich, 2026-12-06): in the editor only the part the camera sees is drawn.
  const box = [-0.6, -0.1, 1.2, 1.5] as const;
  const full = { w: 1200, h: 1500 };
  const look = (pos: [number, number, number], at: [number, number, number], fov = 34) => {
    const camera = new THREE.PerspectiveCamera(fov, 9 / 16, 0.15, 900);
    camera.position.set(...pos);
    camera.lookAt(...at);
    camera.updateMatrixWorld();
    const card = new THREE.Group();
    card.rotation.y = Math.atan2(pos[0], pos[2]);
    card.updateMatrixWorld();
    return { camera, card };
  };
  it("is the whole card from afar and much less of it in a close-up of the head", () => {
    const far = look([0, 0.7, 8], [0, 0.7, 0]);
    expect(seenWindow(far.card, far.camera, full, box)).toEqual([0, 0, full.w, full.h]);
    const close = look([0, 1.15, 0.9], [0, 1.15, 0]);
    const [, top, w, h] = seenWindow(close.card, close.camera, full, box);
    expect(top).toBe(0);
    expect(w * h).toBeLessThan(full.w * full.h * 0.5);
  });
  it("holds everything of the card the camera sees, from any side and distance", () => {
    for (let i = 0; i < 60; i++) {
      const a = (i * 2.399) % (Math.PI * 2);
      const d = 0.6 + (i % 7) * 0.9;
      const y = 0.2 + ((i * 0.37) % 1.4);
      const { camera, card } = look([Math.sin(a) * d, y, Math.cos(a) * d], [((i % 5) - 2) * 0.15, 0.2 + ((i * 0.53) % 1.2), 0], 28 + (i % 4) * 8);
      const [x, top, w, h] = seenWindow(card, camera, full, box);
      for (let gx = 0; gx <= 40; gx++) {
        for (let gy = 0; gy <= 40; gy++) {
          const p = new THREE.Vector3(box[0] + (gx / 40) * box[2], box[1] + (1 - gy / 40) * box[3], 0).applyMatrix4(card.matrixWorld).project(camera);
          if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z < -1 || p.z > 1) continue;
          const [px, py] = [(gx / 40) * full.w, (gy / 40) * full.h];
          expect(px >= x - 1 && px <= x + w + 1 && py >= top - 1 && py <= top + h + 1, `camera ${i}, point ${gx},${gy}`).toBe(true);
        }
      }
    }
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
      expect(a.shoulder.y, id).toBeGreaterThan(r.neck.y - 13);
      expect(a.shoulder.y, id).toBeLessThan(r.ty + 90);
      expect(far(a.shoulder, a.elbow), id).toBeLessThan(BONE + 1);
      expect(far(a.elbow, a.grip), id).toBeLessThan(BONE + PALM + 1);
      // A run's forearm comes towards the camera, so it's seen shorter.
      expect(far(a.elbow, a.grip), id).toBeGreaterThan(_pose === "run" ? 14 : 30);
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
      // `armElbowUp` raises the elbow to the head's height on purpose: its fist may pass near the face.
      if (!a.over && !TO_FACE.includes(pose) && pose !== "armElbowUp") expect(headDistance(r, build, a.grip), id).toBeGreaterThan(0.97);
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

  describe("take any drawing", () => {
    type Solid = (x: number, y: number) => boolean;
    const box = (x0: number, y0: number, x1: number, y1: number): Solid => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const ball = (r: number): Solid => (x, y) => Math.hypot(x, y) <= r;
    const elbow = { x: -100, y: 60 };

    it("by its nearest edge, on the side the arm comes from, with the fingers into it", () => {
      for (const [id, solid, dx, dy, edge] of [
        ["stick", box(-12, -200, 12, 60), 1, 0, 12],
        ["glass", box(-37, -84, 37, 30), 1, 0, 37],
        ["note, by its lower edge", box(-64, -110, 64, 20), 0, -1, 20],
        ["a pole that lies down", box(-200, -10, 200, 10), 0, -1, 10],
      ] as [string, Solid, number, number, number][]) {
        const g = gripOf(solid, elbow);
        expect(Math.cos(g.into) * dx + Math.sin(g.into) * dy, id).toBeGreaterThan(0.8);
        expect(Math.abs(g.edge - edge), id).toBeLessThan(9);
        expect(g.span, id).toBeGreaterThanOrEqual(34);
      }
    });

    it("with short fingers on something small, both hands on something big, and none with nothing", () => {
      expect(gripOf(ball(28), elbow).span).toBeLessThan(30);
      expect(gripOf(() => false, elbow)).toBeNull();
      const big = gripOf(box(-120, -110, 120, 110), elbow);
      expect(big.weight).toBeGreaterThan(0.9);
      expect(Math.abs(big.left + 120)).toBeLessThan(3);
      expect(Math.abs(big.right - 120)).toBeLessThan(3);
      // It starts to be for both hands little by little.
      expect(gripOf(ball(80), elbow).weight).toBeLessThan(0.1);
    });

    it("turning with it little by little", () => {
      let last: { into: number } | null = null;
      for (let deg = -60; deg <= 10; deg++) {
        const a = (deg * Math.PI) / 180;
        const g = gripOf((x: number, y: number) => box(-12, -200, 12, 60)(x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)), elbow);
        if (last) expect(Math.abs(Math.atan2(Math.sin(g.into - last.into), Math.cos(g.into - last.into))), `${deg}`).toBeLessThan(0.2);
        last = g;
      }
    });
  });

  it("feel a wind that is the same on every render, never jumps, and is still when it's off", () => {
    const strong = windOf(1, 0, 0);
    for (let f = 0; f < 300; f++) {
      const a = windAt(strong, f, 2, -3, 1);
      const b = windAt(strong, f + 1, 2, -3, 1);
      expect(windAt(strong, f, 2, -3, 1)).toEqual(a);
      expect(a.lean).toBeGreaterThan(0.3);
      expect(Math.abs(b.lean - a.lean)).toBeLessThan(0.05);
      expect(Math.abs(b.flutter - a.flutter)).toBeLessThan(0.3);
    }
    const off = windAt(windOf(0, 0, 0), 40, 2, -3, 1);
    expect(Math.abs(off.lean) + Math.abs(off.flutter)).toBe(0);
    const keys = [{ at: 0, strength: 0.2 }, { at: 60, strength: 1.5, over: 30 }];
    for (let f = 0; f < 120; f++) expect(Math.abs(windOf(keys, 0, f + 1).strength - windOf(keys, 0, f).strength)).toBeLessThan(0.1);
    expect(windOf(keys, 0, 100).strength).toBeCloseTo(1.5);
    const to = windOf(1, 90, 0).dir;
    expect(Math.hypot(to[0], to[1] + 1)).toBeLessThan(1e-9);
  });

  it("light up once for a lightning, and never flash more than is safe", () => {
    const strikes = [{ at: 30 }, { at: 90, strength: 0.5 }];
    const lit = Array.from({ length: 150 }, (_, f) => flashAt(strikes, f));
    expect(lit[29]).toBe(0);
    expect(lit[30]).toBe(1);
    expect(lit[60]).toBe(0);
    expect(Math.max(...lit.slice(80))).toBe(0.5);
    // Two flickers for each, well under three a second.
    const peaks = lit.filter((v, i) => v > 0.2 && v > (lit[i - 1] ?? 0) && v >= (lit[i + 1] ?? 0)).length;
    expect(peaks).toBe(4);
    expect(flashAt(undefined, 30)).toBe(0);
    const day = resolveLight("storm");
    expect(flashed(day, 0)).toBe(day);
    expect(flashed(day, 1).ambientIntensity).toBeGreaterThan(day.ambientIntensity + 1);
  });

  describe("animals", () => {
    type V = [number, number, number];
    type Joint = { name: string; parent?: string; at: V };
    const still = { pace: 0, phase: 0, sit: 0, lie: 0, eat: 0, lookYaw: 0, lookPitch: 0, mouth: 0, time: 0, mood: 0.3, seed: 1 };
    /** Where a joint is, in the plane the legs move in. */
    const placed = (s: { joints: Joint[] }, b: { root: V; turn: Record<string, V> }, name: string): { y: number; z: number } => {
      const chain: Joint[] = [];
      for (let j = s.joints.find((x) => x.name === name); j; j = s.joints.find((x) => x.name === j!.parent)) chain.unshift(j);
      let at = { y: chain[0].at[1] + b.root[1], z: chain[0].at[2] + b.root[2] };
      let a = b.turn[chain[0].name]?.[0] ?? 0;
      for (let i = 1; i < chain.length; i++) {
        const y = chain[i].at[1] - chain[i - 1].at[1];
        const z = chain[i].at[2] - chain[i - 1].at[2];
        at = { y: at.y + y * Math.cos(a) - z * Math.sin(a), z: at.z + y * Math.sin(a) + z * Math.cos(a) };
        a += b.turn[chain[i].name]?.[0] ?? 0;
      }
      return at;
    };

    it("walk and trot without sliding or sinking their feet", () => {
      for (const [kind, s] of Object.entries(SPECIES) as [string, never][]) {
        const sp = s as { joints: Joint[]; reach: number; leg: (l: string) => string[] };
        for (const pace of [1.2, 2, 4.4]) {
          const g = gaitAt(pace);
          const stride = animalStride(pace) * sp.reach;
          for (const l of LEGS) {
            const toe = sp.leg(l)[3];
            const rest = sp.joints.find((j) => j.name === toe)!.at;
            let first: number | null = null;
            for (let i = 0; i < 40; i++) {
              const u = (i / 40) * g.duty * 0.96 + 0.005;
              const phase = u + g.offset[l];
              const p = placed(sp, bonesOf(s, { ...still, pace, phase }), toe);
              // Where it is on the ground, with what the animal has gone.
              const ground = p.z + u * stride;
              first ??= ground;
              const id = `${kind} ${pace} ${l} ${i}`;
              expect(Math.abs(ground - first), id).toBeLessThan(sp.reach * 0.035);
              expect(Math.abs(p.y - rest[1]), id).toBeLessThan(sp.reach * 0.035);
            }
          }
        }
      }
    });

    it("go from one gait to another, and round their cycle, without a jump", () => {
      for (const s of Object.values(SPECIES) as { joints: Joint[]; reach: number }[]) {
        const names = s.joints.map((j) => j.name);
        const at = (pace: number, phase: number) => bonesOf(s, { ...still, pace, phase });
        for (const pace of [0.6, 1.5, 3, 5, 9]) {
          for (let i = 0; i < 200; i++) {
            const a = at(pace, i / 200);
            const b = at(pace, (i + 1) / 200);
            for (const n of names) {
              const d = (b.turn[n]?.[0] ?? 0) - (a.turn[n]?.[0] ?? 0);
              expect(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))), `${n} ${pace} ${i}`).toBeLessThan(0.3);
            }
          }
        }
        for (let p = 0; p < 12; p += 0.02) for (const n of names) expect(Number.isFinite(at(p, 0.3).turn[n]?.[0] ?? 0)).toBe(true);
      }
    }, 30_000);

    it("birds keep a foot where it was sent, for any pitch of the body", () => {
      const j = (y: number, z: number): V => [0.055, y, z];
      const joints = new Map<string, V>([["pelvis", [0, 0.38, -0.02]], ["leg0L", j(0.28, -0.02)], ["leg1L", j(0.155, -0.05)], ["leg2L", j(0.022, -0.005)]]);
      for (const pitch of [-0.3, 0, 0.3])
        for (const [ahead, lift] of [[0, 0], [0.06, 0], [-0.06, 0], [0.02, 0.05]]) {
          const [a, b, c] = birdSteps.legTurns(joints, "L", 0.36, pitch, ahead, lift);
          // From the hip, down the two bones as turned.
          let ang = pitch + a;
          const hip = { y: 0.36 - 0.1 * Math.cos(pitch), z: -0.02 - 0.1 * Math.sin(pitch) };
          const rot = (y: number, z: number, t: number) => ({ y: y * Math.cos(t) - z * Math.sin(t), z: y * Math.sin(t) + z * Math.cos(t) });
          const k1 = rot(0.155 - 0.28, -0.05 + 0.02, ang);
          ang += b;
          const k2 = rot(0.022 - 0.155, -0.005 + 0.05, ang);
          const foot = { y: hip.y + k1.y + k2.y, z: hip.z + k1.z + k2.z };
          const id = `${pitch} ${ahead} ${lift}`;
          expect(Math.abs(foot.y - (0.022 + lift)), id).toBeLessThan(0.004);
          expect(Math.abs(foot.z - (-0.005 + ahead)), id).toBeLessThan(0.004);
          // The toes stay flat on the ground.
          expect(Math.abs(ang + c), id).toBeLessThan(1e-9);
        }
      // A cycle takes it as far as a foot goes back on the ground, at every speed.
      for (const pace of [0.3, 1, 2]) expect(birdSteps.strideOf(pace, 1) * birdSteps.DUTY).toBeCloseTo(2 * birdSteps.halfStep(pace, 1), 9);
    });

    it("have one closed skin, with bones for every bit of it", () => {
      const s = SPECIES.cat;
      const c = s.coats.orange;
      const skin = skinOf(s.joints, s.muscles(c.parts), "body", c.base, 0.011, c.coat);
      const edges = new Map<string, number>();
      for (let i = 0; i < skin.index.length; i += 3) {
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
          const [x, y] = [skin.index[i + a], skin.index[i + b]].sort((p, q) => p - q);
          edges.set(`${x},${y}`, (edges.get(`${x},${y}`) ?? 0) + 1);
        }
      }
      expect([...edges.values()].filter((n) => n % 2).length).toBe(0);
      for (let i = 0; i < skin.skinWeight.length; i += 4) expect(skin.skinWeight[i] + skin.skinWeight[i + 1] + skin.skinWeight[i + 2] + skin.skinWeight[i + 3]).toBeCloseTo(1, 4);
    });
  });

  it("take a drink by its side, with the hand under the mouth", () => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const kind of ["glass", "mug", "bottle"]) {
        for (const hand of ["L", "R"]) {
          for (const turn of [-0.8, -0.4, 0, 0.4, 0.8]) {
            const id = `${b} ${kind} ${hand} ${turn}`;
            const r: Rig = puppetRig({ design: build, pose: POSES.stand, turn, back: false, hold: [heldDrink({ kind, hand })] });
            const a = hand === "L" ? r.armL : r.armR;
            expect(a.over, id).toBe(false);
            expect((a.grip.x - r.face.mouth.x) * a.k, id).toBeGreaterThan(8);
            expect(a.grip.y, id).toBeGreaterThan(r.face.mouth.y + 50);
          }
        }
      }
    }
  });

  it("keep the hand under the mouth or the eye that what it holds goes to", () => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const to of ["mouth", "eye"]) {
        for (const hand of ["L", "R"]) {
          for (const turn of [-0.8, -0.4, 0, 0.4, 0.8]) {
            const id = `${b} ${to} ${hand} ${turn}`;
            const r: Rig = puppetRig({ design: build, pose: POSES.stand, turn, back: false, hold: [{ hand, to, draw: () => {} }] });
            const a = hand === "L" ? r.armL : r.armR;
            expect(a.over, id).toBe(true);
            expect(a.grip.y, id).toBeGreaterThan(r.face.mouth.y + (to === "mouth" ? 55 : -20));
            expect(Math.min(far(r.face.eyeL, a.grip), far(r.face.eyeR, a.grip)), id).toBeGreaterThan(90);
            expect(a.elbow.y, id).toBeGreaterThan(a.grip.y);
          }
        }
      }
    }
  });

  it("come out from under the head seen from the side too, point and carry below the chin, and leave the hips readable", () => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const t of [-1, -0.6, 0.6, 1]) {
        const at = (pose: string): Rig => rigOf(build, poses[pose], t);
        const side = Math.sign(t);
        const near = (r: Rig) => (side > 0 ? r.armL : r.armR);
        const id = `${b} ${t}`;
        // Lower, its end is seen on the chest and the arm seems to come out of it.
        for (const pose of ["stand", "point", "carry", "cheer"]) expect(near(at(pose)).shoulder.y, `${id} ${pose}`).toBeLessThan(at(pose).neck.y + 22);
        for (const a of [at("point").armL, at("point").armR]) expect(a.grip.y, id).toBeGreaterThan(at("point").neck.y + 24);
        for (const a of [at("carry").armL, at("carry").armR]) expect(a.grip.y, id).toBeGreaterThan(at("carry").neck.y + 90);
        const hips = at("hips");
        // The near hand rests on its own side and its elbow sticks out behind.
        expect(Math.abs(near(hips).grip.x - 380), id).toBeLessThan(hips.tw * 0.42);
        expect((near(hips).elbow.x - near(hips).grip.x) * side, id).toBeLessThan(-40);
        // The fists rest at the waist (the pose was redrawn so the arms no longer hang by the sides).
        expect(near(hips).grip.y, id).toBeGreaterThan(hips.neck.y + 90);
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
    // Thousands of rigs: about 4 s on a CI runner, so the default 5 s fails on a slow one.
  }, 30_000);

  it("have hands that open, close and point little by little, and thumbs that never jump over", () => {
    expect(handOf(POSES.stand.armR).curl).toBeGreaterThan(0.1);
    expect(handOf(POSES.cheer.armR)).toMatchObject({ curl: 0, spread: 1 });
    expect(handOf(POSES.point.armR)).toMatchObject({ curl: 1, index: 1 });
    expect(handOf(walkPose(0.2, 1.7).armL).curl).toBeGreaterThan(0.8);
    // An arm of a project's own pose, with no hand said.
    expect(handOf({ out: 10, swing: 0, bend: 0 })).toEqual(handOf(POSES.stand.armL));
    for (const a of Object.keys(POSES)) {
      for (const b of Object.keys(POSES)) {
        let last = handOf(POSES[a].armR);
        for (let i = 1; i <= 20; i++) {
          const now = handOf(mixPose(POSES[a], POSES[b], i / 20).armR);
          for (const k of ["curl", "spread", "index"]) expect(Math.abs(now[k] - last[k]), `${a} to ${b} ${k}`).toBeLessThan(0.09);
          last = now;
        }
      }
    }
    for (const build of Object.values(BUILDS)) {
      for (const pose of ["stand", "cheer", "walk", "run", "hips"]) {
        for (const arm of ["armL", "armR"]) {
          for (let t = -1; t < 1; t += 0.01) {
            const now = rigOf(build, poses[pose], t)[arm].thumb;
            expect(Math.abs(rigOf(build, poses[pose], t + 0.01)[arm].thumb - now), `${pose} ${arm} ${t}`).toBeLessThan(0.4);
          }
        }
      }
    }
  });

  it("take a sheet by its edges, level, under the chin, with the fingers over it", () => {
    for (const [b, build] of Object.entries(BUILDS)) {
      for (const turn of [-0.6, -0.3, 0, 0.3, 0.6]) {
        for (const [width, height] of [[200, 260], [300, 380], [360, 240]]) {
          const id = `${b} ${turn} ${width}x${height}`;
          const hold = heldSheet({ width, height });
          const r: Rig = puppetRig({ design: build, pose: POSES.stand, turn, back: false, hold });
          expect(hold.map((h: { grip: string }) => h.grip), id).toEqual(["edge", "edge"]);
          expect(r.armL.grip.x, id).toBeLessThan(r.armR.grip.x);
          expect(Math.abs(r.armR.grip.x - r.armL.grip.x - width), id).toBeLessThan(width * 0.16);
          expect(Math.abs(r.armR.grip.y - r.armL.grip.y), id).toBeLessThan(24);
          // From the front the elbows are seen at the sides, and no arm is over the face.
          if (Math.abs(turn) < 0.1 && width < 320) for (const a of [r.armL, r.armR]) expect((a.elbow.x - 380) * a.k, id).toBeGreaterThan(Math.abs(a.shoulder.x - 380) + 60);
          expect(r.armL.over || r.armR.over, id).toBe(false);
          // Its top edge leaves the mouth free.
          const wanted = Math.max(r.neck.y + 140, r.neck.y + 44 + height / 2);
          const low = Math.max(-height * 0.38, Math.min(height * 0.38, r.neck.y + 154 - wanted));
          const middle = (r.armL.grip.y + r.armR.grip.y) / 2 - low;
          expect(middle - height / 2, id).toBeGreaterThan(r.face.mouth.y + 24);
          expect(Math.cos(hold[0].into), id).toBeGreaterThan(0.8);
          expect(Math.cos(hold[1].into), id).toBeLessThan(-0.8);
        }
      }
    }
    const one = heldSheet({ width: 200, height: 150, hands: "R" });
    expect(one).toHaveLength(1);
    expect(Math.sin(one[0].into)).toBeLessThan(-0.9);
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

describe("a real model sitting and lying", () => {
  type Joint = [name: string, parent: string | null, at: [number, number, number], radius: number];
  /** A cat or a dog of tubes on bones, with the body in a group that tips, as the kit holds a model. */
  const animal = (solid: boolean) => {
    const side = (x: number, s: string): Joint[] => [
      [`thigh${s}`, "hips", [x, 0.2, -0.1], 0.02], [`shin${s}`, `thigh${s}`, [x, 0.13, -0.06], 0.006], [`foot${s}`, `shin${s}`, [x, 0.06, -0.12], 0.012], [`toe${s}`, `foot${s}`, [x, 0.01, -0.09], 0.005],
      [`arm${s}`, "chest", [x, 0.19, 0.12], 0.02], [`fore${s}`, `arm${s}`, [x, 0.12, 0.1], 0.008], [`hand${s}`, `fore${s}`, [x, 0.01, 0.12], 0.005],
    ];
    const joints: Joint[] = [
      ["hips", null, [0, 0.22, -0.12], 0.045], ["back", "hips", [0, 0.22, 0], 0.05], ["chest", "back", [0, 0.22, 0.12], 0.05], ["neck", "chest", [0, 0.26, 0.17], 0.03],
      ["tail1", "hips", [0, 0.23, -0.16], 0.012], ["tail2", "tail1", [0, 0.21, -0.23], 0.01], ["tail3", "tail2", [0, 0.18, -0.29], 0.008],
      ...side(0.04, "L"), ...side(-0.04, "R"),
    ];
    const bones = new Map<string, InstanceType<typeof THREE.Bone>>();
    const points: number[] = [];
    const index: number[] = [];
    const weight: number[] = [];
    const holder = new THREE.Group();
    const tilt = new THREE.Group();
    holder.add(tilt);
    joints.forEach(([name, parent, at]) => {
      const b = new THREE.Bone();
      b.name = name;
      const from = joints.find((j) => j[0] === parent)?.[2] ?? [0, 0, 0];
      b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      bones.set(name, b);
      if (parent) bones.get(parent)!.add(b);
    });
    joints.forEach(([name, parent, at, r], i) => {
      const next = joints.find((j) => j[1] === name)?.[2] ?? at;
      // A leg of one piece from the hock down: its toes' skin hangs from the foot.
      const own = solid && name.startsWith("toe") ? joints.findIndex((j) => j[0] === parent) : i;
      for (let u = 0; u <= 1; u += 0.25) for (let k = 0; k < 8; k++) {
        const turn = (k / 8) * Math.PI * 2;
        points.push(at[0] + (next[0] - at[0]) * u + Math.cos(turn) * r, at[1] + (next[1] - at[1]) * u + Math.sin(turn) * r, at[2] + (next[2] - at[2]) * u);
        index.push(own, 0, 0, 0);
        weight.push(1, 0, 0, 0);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(index, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weight, 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    mesh.add(bones.get("hips")!);
    tilt.add(mesh);
    holder.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([...bones.values()]));
    const leg = (s: "L" | "R") => [
      { chain: [`thigh${s}`, `shin${s}`, `foot${s}`], tip: `toe${s}`, leg: `H${s}` },
      { chain: [`arm${s}`, `fore${s}`], tip: `hand${s}`, leg: `F${s}` },
    ];
    const rig = buildLegs(holder, { legs: [...leg("L"), ...leg("R")], spine: ["hips", "back"] }, tilt, { tail: bones.get("tail1"), neck: bones.get("neck") });
    const rest = [...bones.values()].map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone() }));
    /** Every point of the skin in a pose, and the angle of each bone of the back from the one before. */
    const pose = (sit: number, lie: number) => {
      for (const { b, p, q } of rest) {
        b.position.copy(p);
        b.quaternion.copy(q);
      }
      const at = { speed: 0, phase: 0, sit, lie, time: 0 };
      const { pitch } = settleBody(rig, holder, tilt, at);
      layTail(rig, holder, at);
      poseLegs(rig, holder, { ...at, pitch }, tilt);
      holder.updateMatrixWorld(true);
      return Array.from({ length: points.length / 3 }, (_, i) => mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
    };
    const bend = () => Math.max(...["back", "chest"].map((n) => bones.get(n)!.quaternion.angleTo(new THREE.Quaternion())), bones.get("hips")!.quaternion.angleTo(new THREE.Quaternion()));
    return { rig, pose, bend };
  };
  const low = (skin: InstanceType<typeof THREE.Vector3>[]) => Math.min(...skin.map((v) => v.y));

  it.each([["a cat's legs, of one piece from the hock", true], ["a dog's, with a paw of its own", false]])("keeps everything on its ground: %s", (_, solid) => {
    const { rig, pose, bend } = animal(solid);
    expect(rig).not.toBeNull();
    for (const [sit, lie] of [[1, 0], [0, 1]]) {
      const skin = pose(sit, lie);
      expect(low(skin)).toBeGreaterThan(-0.004);
      // It does come down, and its back curves without breaking at one bone.
      expect(Math.min(...skin.slice(0, 40).map((v) => v.y))).toBeLessThan(sit ? 0.09 : 0.06);
      expect(bend()).toBeLessThan(0.35);
    }
  });

  it.each([["sitting down", (k: number) => [k, 0]], ["lying down", (k: number) => [0, k]], ["from sitting to lying", (k: number) => [1 - k, k]]] as const)("never jumps nor sinks on the way: %s", (_, at) => {
    for (const solid of [true, false]) {
      const { pose } = animal(solid);
      let last = pose(...(at(0) as [number, number]));
      for (let i = 1; i <= 60; i++) {
        const skin = pose(...(at(i / 60) as [number, number]));
        expect(low(skin)).toBeGreaterThan(-0.012);
        expect(Math.max(...skin.map((v, j) => v.distanceTo(last[j])))).toBeLessThan(0.035);
        last = skin;
      }
    }
  });
});

describe("the kit's code", () => {
  it("is a pure function of the frame: no clock, no chance, no CSS motion", () => {
    const dir = path.resolve("src-tauri/resources/video-template/nyxs/kit3d");
    for (const f of fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x))) {
      const code = fs.readFileSync(path.join(dir, f), "utf8");
      expect(code, f).not.toMatch(/Math\.random|Date\.now|performance\.now|setTimeout|setInterval|state\.clock|getElapsedTime|@keyframes|transition:/);
    }
  });
});
