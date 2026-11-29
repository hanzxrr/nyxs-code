import { describe, expect, it } from "vitest";
import type { Demo, DemoFrame } from "@/lib/demo/demoApi";
import { clock, demoSkillPrompt, pickFrames } from "@/lib/demo/demoPrompt";

const frame = (index: number, atMs: number, reason: DemoFrame["reason"], process = "excel.exe"): DemoFrame => ({
  index,
  atMs,
  title: `Book ${index}`,
  process,
  reason,
});

describe("a recorded demonstration", () => {
  it("tells times as minutes and seconds, with hours past an hour", () => {
    expect(clock(0)).toBe("00:00");
    expect(clock(65_400)).toBe("01:05");
    expect(clock(3_725_000)).toBe("1:02:05");
  });

  it("sends every window brought to the front, then changes spread over the recording, in order", () => {
    const frames = [
      frame(0, 0, "start"),
      ...Array.from({ length: 20 }, (_, i) => frame(i + 1, 1000 * (i + 1), "change")),
      frame(21, 30_000, "window", "chrome.exe"),
    ];
    const picked = pickFrames(frames, 6);
    expect(picked).toHaveLength(6);
    expect(picked).toContain(0);
    expect(picked).toContain(21);
    const times = picked.map((i) => frames[i].atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("keeps all the frames when there are few", () => {
    const frames = [frame(0, 0, "start"), frame(1, 5000, "change")];
    expect(pickFrames(frames)).toEqual([0, 1]);
  });

  it("asks for a draft to review, listing the windows, the frames sent and the narration", () => {
    const demo: Demo = {
      id: "demo-1",
      durationMs: 95_000,
      frames: [frame(0, 0, "start"), frame(1, 40_000, "window", "chrome.exe")],
      windows: [
        { atMs: 0, title: "Book 0", process: "excel.exe" },
        { atMs: 40_000, title: "", process: "chrome.exe" },
      ],
      hitLimit: false,
    };
    const prompt = demoSkillPrompt(demo, [1], "  I copy the totals into the report  ");
    expect(prompt).toContain("Length: 01:35");
    expect(prompt).toContain('- 00:00 excel.exe — "Book 0"');
    expect(prompt).toContain("- 00:40 chrome.exe\n");
    expect(prompt).toContain('1. 00:40 — chrome.exe — "Book 1"');
    expect(prompt).not.toContain('1. 00:00');
    expect(prompt).toContain("I copy the totals into the report\n</demonstration>");
    expect(prompt).toContain(".nyxs/skills/<name>/SKILL.md");
    expect(prompt).toContain("don't write the file yet");
  });

  it("says when there is no narration", () => {
    const demo: Demo = { id: "d", durationMs: 1000, frames: [], windows: [], hitLimit: false };
    expect(demoSkillPrompt(demo, [], "")).toContain("(none: work the steps out");
  });
});
