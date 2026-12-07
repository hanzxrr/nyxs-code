import { describe, expect, it } from "vitest";
import { blockCause, describeLongFrame, describeReload, describeStartup, longFrameLogger, noteUiBlock, recentUiBlocks, type LongFrame } from "@/lib/perfWatch";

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
});

describe("the start-up line", () => {
  it("gives each stage since the process started", () => {
    expect(describeStartup({ setup: 412.4, mount: 903.6, sidebar: 1101, ready: 1290 })).toBe(
      "[startup] setup 412 ms, mounted 904 ms, sidebar painted 1101 ms, ready to type 1290 ms (since the process started)",
    );
  });

  it("gives a reload's stages since the reload started", () => {
    expect(describeReload({ mount: 2403.4, sidebar: 2410, ready: 2511.6 })).toBe(
      "[startup] reload: mounted 2403 ms, sidebar painted 2410 ms, ready to type 2512 ms (since the reload started)",
    );
  });
});
