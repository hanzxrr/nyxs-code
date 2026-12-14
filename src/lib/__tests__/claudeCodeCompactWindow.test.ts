import { expect, it } from "vitest";
import { claudeCodeCompactWindow } from "@/lib/claudeCodeCompactWindow";

it("reads the size chosen, and the switch it replaced as the whole window", () => {
  expect(claudeCodeCompactWindow(null)).toBeNull();
  expect(claudeCodeCompactWindow({})).toBeNull();
  expect(claudeCodeCompactWindow({ claudeCodeFullContext: true })).toBe(1_000_000);
  expect(claudeCodeCompactWindow({ claudeCodeFullContext: true, claudeCodeCompactWindow: 300_000 })).toBe(300_000);
  expect(claudeCodeCompactWindow({ claudeCodeFullContext: true, claudeCodeCompactWindow: "auto" })).toBe("auto");
});

it("leaves out a size Claude Code wouldn't take", () => {
  for (const bad of [50_000, 2_000_000, 300_000.5, "300000", true]) {
    expect(claudeCodeCompactWindow({ claudeCodeCompactWindow: bad })).toBeNull();
  }
});
