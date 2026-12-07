import { describe, expect, it } from "vitest";
import { SHORTCUTS, shortcutAction, shortcutGroups } from "../shortcuts";

const key = (k: string, mods: Partial<{ ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }> = {}) => ({
  key: k,
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
});

describe("the editor's shortcuts", () => {
  it("reads the same keys the panel shows", () => {
    expect(shortcutAction(key("z", { ctrl: true }))).toBe("undo");
    expect(shortcutAction(key("Z", { ctrl: true, shift: true }))).toBe("redo");
    expect(shortcutAction(key("y", { meta: true }))).toBe("redo");
    expect(shortcutAction(key(" "))).toBe("play");
    expect(shortcutAction(key("ArrowLeft"))).toBe("frame-back");
    expect(shortcutAction(key("ArrowRight", { shift: true }))).toBe("frame-forward-ten");
    expect(shortcutAction(key("Delete"))).toBe("delete");
    expect(shortcutAction(key("Backspace", { shift: true }))).toBe("ripple-delete");
    expect(shortcutAction(key("?"))).toBe("help");
    expect(shortcutAction(key("Escape"))).toBe("escape");
  });

  it("takes ? with the Shift every layout types it with", () => {
    expect(shortcutAction(key("?", { shift: true }))).toBe("help");
    expect(shortcutAction(key("I", { shift: true }))).toBeNull();
  });

  it("leaves alone what no row claims", () => {
    expect(shortcutAction(key("x"))).toBeNull();
    expect(shortcutAction(key("z"))).toBeNull();
    expect(shortcutAction(key("ArrowLeft", { ctrl: true }))).toBeNull();
  });

  it("draws each row once, in its group, with keys of its own", () => {
    const groups = shortcutGroups();
    expect(groups.map((g) => g.group)).toEqual(["playback", "edit", "timeline"]);
    const drawn = groups.flatMap((g) => g.rows);
    expect(new Set(drawn.map((r) => r.keys)).size).toBe(drawn.length);
    expect(drawn.some((r) => r.label === "scPlay")).toBe(true);
    expect(SHORTCUTS.some((r) => r.hidden)).toBe(true);
  });
});
