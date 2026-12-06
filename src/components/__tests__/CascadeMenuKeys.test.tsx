// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CascadeMenu, MenuItem, MenuSub } from "@/components/artifacts/CascadeMenu";

describe("CascadeMenu keyboard", () => {
  it("focuses the chosen item, walks the items with the arrows and opens a submenu with →", async () => {
    render(
      <CascadeMenu anchor={{ point: { x: 10, y: 10 } }} onClose={() => {}}>
        <MenuItem label="Small" onSelect={() => {}} />
        <MenuItem label="Medium" checked onSelect={() => {}} />
        <MenuItem label="Off" disabled onSelect={() => {}} />
        <MenuSub id="more" label="More">
          <MenuItem label="Huge" onSelect={() => {}} />
        </MenuSub>
      </CascadeMenu>,
    );
    await act(async () => {});
    expect(document.activeElement?.textContent).toContain("Medium");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("More");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    await act(async () => {});
    expect(screen.getByRole("menuitem", { name: "Huge" })).toBeTruthy();
    expect(document.activeElement?.textContent).toContain("Huge");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement?.textContent).toContain("More");
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement?.textContent).toContain("Small");
  });

  it("says why an item is disabled on hover and to screen readers", async () => {
    render(
      <CascadeMenu anchor={{ point: { x: 10, y: 10 } }} onClose={() => {}}>
        <MenuItem label="Delete" disabled reason="Locked: unlock first" onSelect={() => {}} />
        <MenuItem label="Copy" reason="Not shown while enabled" onSelect={() => {}} />
      </CascadeMenu>,
    );
    await act(async () => {});
    const del = screen.getByRole("menuitem", { name: /Delete/ });
    expect(del.textContent).toContain("Locked: unlock first");
    expect(del.parentElement?.getAttribute("data-tooltip")).toBe("Locked: unlock first");
    const copy = screen.getByRole("menuitem", { name: "Copy" });
    expect(copy.parentElement?.getAttribute("data-tooltip")).toBeNull();
  });
});
