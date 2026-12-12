import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const moduleUrl = pathToFileURL(path.join(repoRoot, "src-tauri/resources/video-template/nyxs/encoder.mjs")).href;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plain .mjs of the video runtime, without types.
let encoder: any;
const dirs: string[] = [];
const fakeRenderer = { RenderInternals: { callFf: () => {}, getExecutablePath: () => "/rt/ffmpeg" } };

beforeAll(async () => {
  encoder = await import(/* @vite-ignore */ moduleUrl);
});

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function runtimeDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), "nyxs-encoder-"));
  dirs.push(d);
  return d;
}

describe("render encoder", () => {
  it("picks the hardware encoder per codec and platform", () => {
    expect(encoder.hardwareEncoder("h264", "win32")).toBe("h264_nvenc");
    expect(encoder.hardwareEncoder("h265", "linux")).toBe("hevc_nvenc");
    expect(encoder.hardwareEncoder("h264", "darwin")).toBe("h264_videotoolbox");
    expect(encoder.hardwareEncoder("vp9", "win32")).toBeNull();
    expect(encoder.hardwareEncoder("prores", "darwin")).toBeNull();
  });

  it("maps the quality presets to the measured CQ, and anything else between and past them", () => {
    expect([16, 20, 28].map((c) => encoder.crfToCq("h264", c))).toEqual([18, 24, 34]);
    expect([20, 25, 31].map((c) => encoder.crfToCq("h265", c))).toEqual([26, 32, 38]);
    expect(encoder.crfToCq("h264", 18)).toBe(21);
    expect(encoder.crfToCq("h264", undefined)).toBe(21);
    expect(encoder.crfToCq("h264", 1)).toBe(3);
    expect(encoder.crfToCq("h264", 51)).toBe(51);
  });

  it("gives VideoToolbox a bitrate Remotion accepts", () => {
    expect(encoder.bitrateFor("h264", 16, 1920 * 1080 * 60)).toBe("22395k");
    expect(encoder.bitrateFor("h264", 51, 320 * 180 * 30)).toBe("500k");
  });

  it("adds the encoder's arguments before the output", () => {
    const args = ["-c:v", "h264_nvenc", "-pix_fmt", "yuv420p", "-y", "out.mp4"];
    expect(encoder.encoderIn(args)).toBe("h264_nvenc");
    expect(encoder.encoderIn(["-c:v", "copy", "-y", "o"])).toBeNull();
    expect(encoder.encoderIn(["-y", "o"])).toBeNull();
    expect(encoder.withEncoderArgs(args, ["-cq", "18"])).toEqual(["-c:v", "h264_nvenc", "-pix_fmt", "yuv420p", "-cq", "18", "-y", "out.mp4"]);
  });

  it("caps the concurrency by cores and by free memory, harder for 3D scenes", () => {
    const GB = 1024 ** 3;
    const plenty = { free: 64 * GB };
    expect([1, 4, 8, 16, 32].map((n) => encoder.renderConcurrency(n, plenty))).toEqual([1, 2, 3, 5, 6]);
    const scenes = { compositions: [{ tracks: [{ clips: [{ type: "video" }, { type: "scene" }] }] }] };
    // A 3D tab is its own 2.5 GB and its part of the GPU process: 23 GB free is room for two (four were opened,
    // and the computer ran out), 12 GB for one; a 2D video takes five there.
    expect(encoder.renderConcurrency(12, { timeline: scenes, free: 23.5 * GB })).toBe(2);
    expect(encoder.renderConcurrency(16, { timeline: scenes, free: 12 * GB })).toBe(1);
    expect(encoder.renderConcurrency(16, { timeline: { compositions: [{ tracks: [{ clips: [{ type: "video" }] }] }] }, free: 12 * GB })).toBe(5);
    // Never none.
    expect(encoder.renderConcurrency(16, { timeline: scenes, free: 1 * GB })).toBe(1);
  });

  const pick = (dir: string, probe: () => Promise<void>, now = 1000, extra = {}) =>
    encoder.pickEncoder({ renderer: fakeRenderer, runtimeDir: dir, codec: "h264", crf: 16, pixelsPerSecond: 1, platform: "win32", probe, now, ...extra });

  it("caches a good probe until an encode fails", async () => {
    const dir = runtimeDir();
    let calls = 0;
    const plan = await pick(dir, async () => { calls++; });
    expect(plan.encoder).toBe("h264_nvenc");
    expect(plan.args).toContain("-b_ref_mode");
    expect(plan.videoBitrate).toBeUndefined();
    await pick(dir, async () => { calls++; }, 1e12);
    expect(calls).toBe(1);
    encoder.forgetEncoder(fakeRenderer, dir, "h264_nvenc");
    await pick(dir, async () => { calls++; });
    expect(calls).toBe(2);
  });

  it("falls back to simpler arguments for older GPUs", async () => {
    let calls = 0;
    const plan = await pick(runtimeDir(), async () => {
      if (++calls === 1) throw new Error("B frames as references not supported");
    });
    expect(plan.args).not.toContain("-b_ref_mode");
    expect(plan.args).toContain("-cq");
  });

  it("uses the CPU without a GPU, and tries again after a while", async () => {
    const dir = runtimeDir();
    let calls = 0;
    const fail = async () => { calls++; throw new Error("No capable devices found"); };
    expect(await pick(dir, fail)).toBeNull();
    expect(calls).toBe(2);
    expect(await pick(dir, fail, 2000)).toBeNull();
    expect(calls).toBe(2);
    expect(await pick(dir, fail, 2000 + 2 * 3600 * 1000)).toBeNull();
    expect(calls).toBe(4);
  });

  it("gives drawn pictures one quantizer, and footage its adaptive quality", async () => {
    const dir = runtimeDir();
    const drawn = await pick(dir, async () => {}, 1000, { drawn: true });
    expect(drawn.args.slice(0, 4)).toEqual(["-rc", "constqp", "-qp", "18"]);
    expect(drawn.args).toContain("high");
    expect(drawn.args).not.toContain("-spatial-aq");
    const footage = await pick(dir, async () => {}, 1000);
    expect(footage.args).toContain("-spatial-aq");
    const hevc = await pick(dir, async () => {}, 1000, { drawn: true, codec: "h265", crf: 25 });
    expect(hevc.args).toContain("27");
    expect(hevc.args).not.toContain("-profile:v");
    expect(encoder.drawnQp("h264", undefined)).toBe(20);
    expect(encoder.drawnQp("h264", 51)).toBe(51);
  });

  it("proves drawn and footage arguments apart, and forgets both after a failure", async () => {
    const dir = runtimeDir();
    let calls = 0;
    const probe = async () => { calls++; };
    await pick(dir, probe);
    await pick(dir, probe, 1000, { drawn: true });
    await pick(dir, probe, 1000, { drawn: true });
    expect(calls).toBe(2);
    encoder.forgetEncoder(fakeRenderer, dir, "h264_nvenc");
    await pick(dir, probe);
    await pick(dir, probe, 1000, { drawn: true });
    expect(calls).toBe(4);
  });

  it("skips codecs and Remotion versions without a hardware path", async () => {
    const dir = runtimeDir();
    const never = async () => { throw new Error("must not probe"); };
    expect(await pick(dir, never, 1000, { codec: "vp9" })).toBeNull();
    expect(await pick(dir, never, 1000, { renderer: {} })).toBeNull();
  });

  it("gives VideoToolbox its bitrate", async () => {
    const plan = await pick(runtimeDir(), async () => {}, 1000, { platform: "darwin", pixelsPerSecond: 1920 * 1080 * 60 });
    expect(plan.encoder).toBe("h264_videotoolbox");
    expect(plan.args).toEqual([]);
    expect(plan.videoBitrate).toBe("22395k");
  });

  it("rounds the scale to a whole, even picture", () => {
    const short = { width: 1080, height: 1920 };
    for (const asked of [1.3333333333, 4 / 3, 1.33333, 0.6666666667, 0.333, 0.35, 0.1875, 2]) {
      const scale = encoder.wholeScale(short, asked);
      expect((short.width * scale) % 2).toBe(0);
      expect((short.height * scale) % 2).toBe(0);
      expect(Math.abs(scale / asked - 1)).toBeLessThan(0.04);
    }
    expect(encoder.wholeScale(short, 1.3333333333)).toBe(1440 / 1080);
    expect(encoder.wholeScale(short, 1)).toBe(1);
    // Nothing near fits: the render gets what was asked, as before.
    expect(encoder.wholeScale({ width: 1081, height: 1919 }, 0.5)).toBe(0.5);
  });
});

describe("full repaint", () => {
  it("adds the flag to Remotion's Chrome, once, and to nothing else", async () => {
    const url = pathToFileURL(path.join(repoRoot, "src-tauri/resources/video-template/nyxs/lib/fullRepaint.mjs")).href;
    const { repaintWhole, FULL_REPAINT } = await import(/* @vite-ignore */ url);
    const calls: unknown[][] = [];
    const fake = { spawn: (...args: unknown[]) => calls.push(args) };
    repaintWhole(fake);
    repaintWhole(fake);
    const chrome = ["--force-color-profile=srgb", "--remote-debugging-port=0"];
    fake.spawn("chrome", chrome, { env: {} });
    fake.spawn("ffmpeg", ["-i", "a.mp4"]);
    fake.spawn("taskkill");
    expect(calls).toEqual([
      ["chrome", [FULL_REPAINT, ...chrome], { env: {} }],
      ["ffmpeg", ["-i", "a.mp4"]],
      ["taskkill", undefined],
    ]);
  });
});
