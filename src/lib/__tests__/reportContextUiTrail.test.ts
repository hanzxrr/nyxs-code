// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string) => (cmd === "nyxs_trail" ? [{ what: "agent_git", ago: 500, times: 3 }] : null)),
}));

import { areaOf, keyName, noteUiStep, recentTrail, uiTrail } from "@/lib/reportContext";

const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  keyName({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("the interface's trail", () => {
  it("names shortcuts but never what was typed", () => {
    expect(key("a")).toBeNull();
    expect(key("A", { shiftKey: true })).toBeNull();
    expect(key("Backspace")).toBeNull();
    expect(key("k", { ctrlKey: true })).toBe("Ctrl+K");
    expect(key("Enter")).toBe("Enter");
    expect(key("Escape")).toBe("Escape");
    expect(key("Tab", { shiftKey: true })).toBe("Shift+Tab");
  });

  it("places an element by the app's landmarks", () => {
    document.body.innerHTML = `
      <aside data-mod-panel><button id="a">x</button></aside>
      <div role="menu"><div role="menuitem" id="b">x</div></div>
      <form><textarea data-composer></textarea><button id="c">send</button></form>
      <main><button id="d">x</button></main>`;
    const at = (id: string) => areaOf(document.getElementById(id));
    expect([at("a"), at("b"), at("c"), at("d")]).toEqual(["sidebar", "menu", "composer", "main"]);
  });

  it("counts repeats as one step and goes with the native trail, newest first", async () => {
    noteUiStep("ui:click button in sidebar", 1_000);
    noteUiStep("ui:click button in sidebar", 2_000);
    noteUiStep("ui:key Ctrl+K in window", 2_900);
    expect(uiTrail(3_000)).toEqual([
      { what: "ui:click button in sidebar", ago: 1_000, times: 2 },
      { what: "ui:key Ctrl+K in window", ago: 100, times: 1 },
    ]);
    vi.spyOn(performance, "now").mockReturnValue(3_000);
    expect((await recentTrail()).map((s) => s.what)).toEqual(["ui:key Ctrl+K in window", "agent_git", "ui:click button in sidebar"]);
  });
});
