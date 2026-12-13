import { describe, expect, it, vi } from "vitest";
import { blockCause, describeLoad, describeLongFrame, describeReload, describeStartup, longFrameLogger, noteShaderBuild, noteUiBlock, recentBlocks, recentUiBlocks, shaderBuildBehind, type LongFrame } from "@/lib/perfWatch";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", () => ({ invoke }));

const frame = (duration: number, startTime = 12_300): LongFrame => ({
  startTime,
  duration,
  blockingDuration: duration - 50,
  scripts: [
    { invoker: "BUTTON#send.onclick", sourceURL: "http://tauri.localhost/assets/index-abc.js?v=1", sourceFunctionName: "handleSend", sourceCharPosition: 4521, duration: 40 },
    { invoker: "TimerHandler:setTimeout", sourceURL: "http://tauri.localhost/assets/chat-def.js", sourceFunctionName: "", sourceCharPosition: 10, duration: duration - 60, forcedStyleAndLayoutDuration: 30 },
  ],
});

describe("frames that block the interface", () => {
  it("say how long, when, and what ran longest first", () => {
    expect(describeLongFrame(frame(340))).toBe(
      "[ui-block] 340 ms frame (290 ms blocking) at 12.3 s: 280 ms in TimerHandler:setTimeout (chat-def.js:10, 30 ms forced layout); 40 ms in BUTTON#send.onclick (handleSend index-abc.js:4521)",
    );
    expect(describeLongFrame({ startTime: 0, duration: 250 })).toBe("[ui-block] 250 ms frame at 0.0 s");
  });

  it("only count past 200 ms, one line every 10 s, with the ones in between counted", () => {
    const lines: string[] = [];
    let t = 0;
    const take = longFrameLogger((l) => lines.push(l), () => t);
    take(frame(150));
    expect(lines).toHaveLength(0);
    take(frame(300));
    t = 2_000;
    take(frame(900));
    take(frame(400));
    expect(lines).toHaveLength(1);
    t = 12_000;
    take(frame(250));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^\[ui-block\] 250 ms frame .* \(\+2 more before it, longest 900 ms\)$/);
  });
  it("give a freeze of a second or more its own line", () => {
    const lines: string[] = [];
    let t = 0;
    const take = longFrameLogger((l) => lines.push(l), () => t);
    take(frame(300));
    t = 1_000;
    take(frame(5_144));
    t = 2_000;
    take(frame(1_500));
    expect(lines.map((l) => l.split(" ms")[0])).toEqual(["[ui-block] 300", "[ui-block] 5144"]);
    t = 7_000;
    take(frame(2_000));
    expect(lines[2]).toContain("(+1 more before it, longest 1500 ms)");
  });

  it("say how long a frame without a script waited to be drawn", () => {
    expect(describeLongFrame({ startTime: 1_000, duration: 2_001, blockingDuration: 0, renderStart: 2_990 })).toBe(
      "[ui-block] 2001 ms frame (0 ms blocking) at 1.0 s, waited 1990 ms to be drawn",
    );
    expect(describeLongFrame({ startTime: 1_000, duration: 2_001, blockingDuration: 0, renderStart: 0 })).not.toContain("waited");
    expect(describeLongFrame({ ...frame(2_001), renderStart: 14_000 })).not.toContain("waited");
  });

  it("say how busy the PC was", () => {
    expect(describeLoad({ cpu: 97, memory: 61, work: [{ name: "rustc", count: 13, cpu: 71 }] })).toBe("CPU 97%, memory 61%, rustc ×13 71%");
    expect(describeLoad({ cpu: null, memory: null, work: [] })).toBe("");
    expect(describeLoad(null)).toBe("");
  });

  it("are put down to a video scene's shaders only when they waited right after a build", () => {
    const now = 1_000_000;
    // The page's clock reads 20 s: this frame ran from 8 s to 19.7 s.
    const waited: LongFrame = { startTime: 8_000, duration: 11_700, blockingDuration: 0, renderStart: 19_699 };
    const started = now - 12_000;
    const behind = (f: LongFrame) => shaderBuildBehind(f, now, 20_000);
    expect(behind(waited)).toBeUndefined();
    noteShaderBuild(started - 60_000, vi.fn());
    noteShaderBuild(now, vi.fn());
    expect(behind(waited)).toBeUndefined();
    const slow = vi.fn();
    noteShaderBuild(started - 500, slow);
    expect(behind(waited)?.slow).toBe(slow);
    expect(behind({ ...waited, blockingDuration: 11_650 })).toBeUndefined();
  });

  it("keep the latest five for Diagnostics, newest first, with what ran longest", () => {
    expect(blockCause(frame(340))).toBe("280 ms · TimerHandler:setTimeout (chat-def.js:10)");
    expect(blockCause({ startTime: 0, duration: 250 })).toBe("");
    noteUiBlock(frame(150), 1_000);
    expect(recentUiBlocks()).toEqual({ count: 0, latest: [] });
    for (let i = 1; i <= 7; i++) noteUiBlock(frame(200 + i, i * 1000), 1_000);
    const { count, latest } = recentUiBlocks();
    expect(count).toBe(7);
    expect(latest.map((b) => b.duration)).toEqual([207, 206, 205, 204, 203]);
    expect(latest[0]).toMatchObject({ at: 8_000, blocking: 157 });
  });

  it("are listed with the times the main thread didn't answer", async () => {
    const load = { cpu: 90, memory: null, work: [] };
    invoke.mockResolvedValueOnce([2, [{ at: 7_500, duration: 2_300, command: "rag_index", load }, { at: 10, duration: 1_200, command: null, load }]]);
    const { count, latest } = await recentBlocks();
    expect(count).toBe(9);
    expect(latest.map((b) => b.at)).toEqual([8_000, 7_500, 7_000, 6_000, 5_000]);
    expect(latest[1]).toMatchObject({ duration: 2_300, cause: "rag_index", load });
    invoke.mockRejectedValueOnce(new Error("no backend"));
    expect((await recentBlocks()).count).toBe(7);
  });
});

describe("the start-up line", () => {
  it("gives each stage since the process started", () => {
    expect(describeStartup({ setup: 412.4, mount: 903.6, sidebar: 1101, ready: 1290 })).toBe(
      "[startup] setup 412 ms, mounted 904 ms, sidebar painted 1101 ms, ready to type 1290 ms (since the process started)",
    );
  });

  it("gives a reload's stages since the reload started", () => {
    expect(describeReload({ mount: 2403.4, sidebar: 2410, ready: 2511.6 }, "F5")).toBe(
      "[startup] reload: mounted 2403 ms, sidebar painted 2410 ms, ready to type 2512 ms (since the reload started), cause: F5",
    );
  });
});
