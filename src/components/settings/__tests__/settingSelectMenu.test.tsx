// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingSelect } from "../SettingSelect";

const options = [
  { id: "a", label: "Uno" },
  { id: "b", label: "Dos" },
];

function rectAt(top: number): DOMRect {
  return { top, bottom: top + 27, left: 600, right: 700, width: 100, height: 27, x: 600, y: top, toJSON: () => ({}) } as DOMRect;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a settings dropdown's menu", () => {
  it("is drawn over the window, outside the scrolling pane that holds the button", () => {
    const view = render(
      <div data-testid="pane" style={{ overflow: "auto" }}>
        <SettingSelect pane value="a" options={options} onChange={() => {}} ariaLabel="Sonido" />
      </div>,
    );
    fireEvent.click(view.getByRole("button", { name: "Sonido" }));
    const menu = view.getByRole("menu");
    expect(view.getByTestId("pane").contains(menu)).toBe(false);
    expect(menu.className).toContain("fixed");
  });

  it("opens above the button when there's no room under it", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rectAt(window.innerHeight - 40));
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 120 });
    const view = render(<SettingSelect pane value="a" options={options} onChange={() => {}} ariaLabel="Sonido" />);
    fireEvent.click(view.getByRole("button", { name: "Sonido" }));
    const menu = view.getByRole("menu");
    expect(menu.style.bottom).not.toBe("");
    expect(menu.style.top).toBe("");
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
  });

  it("closes when a click lands outside both the button and the menu, not inside the menu", () => {
    const view = render(<SettingSelect pane value="a" options={options} onChange={() => {}} ariaLabel="Sonido" />);
    fireEvent.click(view.getByRole("button", { name: "Sonido" }));
    fireEvent.mouseDown(view.getByRole("menu"));
    expect(view.queryByRole("menu")).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(view.queryByRole("menu")).toBeNull();
  });
});
