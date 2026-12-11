// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { revealSettingRow } from "../revealSettingRow";

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("revealSettingRow", () => {
  it("lights up the stand-in row once the page has shown without the one asked for", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<div id="root"><div data-setting-row><span data-setting-label>Theme</span></div></div>`;
    const root = () => document.getElementById("root");
    revealSettingRow(root, "Dark theme", "Theme", 200);
    vi.advanceTimersByTime(50);
    expect(document.querySelector(".setting-flash")).toBeNull();
    vi.advanceTimersByTime(200);
    expect(document.querySelector("[data-setting-row]")!.classList.contains("setting-flash")).toBe(true);
  });
});
