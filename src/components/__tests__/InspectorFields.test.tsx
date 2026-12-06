// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ColorField, CornersField, FontField, NumInput, PartsField, Row } from "@/components/artifacts/design/inspector/fields";
import { getTranslations } from "@/lib/i18n";
import { DesignColors, DesignFonts } from "@/lib/artifacts/design/designColors";

// jsdom has no PointerEvent: without it a pointer event carries no clientX.
if (!("PointerEvent" in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};

describe("inspector fields", () => {
  it("sets the radius on every corner, or on each one with the per-corner toggle", () => {
    const t = getTranslations("en-US").design as unknown as Record<string, string>;
    const onChange = vi.fn();
    render(<CornersField values={[8, 8, 8, 8]} onChange={onChange} t={t} />);
    const all = screen.getByLabelText(t.radius) as HTMLInputElement;
    expect(all.value).toBe("8");
    fireEvent.click(screen.getByRole("button", { name: t.editRadiusCorners }));
    const bottomLeft = screen.getByLabelText(`${t.radius} ${t.bottomLeft.toLowerCase()}`);
    fireEvent.focus(bottomLeft);
    fireEvent.change(bottomLeft, { target: { value: "0" } });
    fireEvent.blur(bottomLeft);
    // CSS order: top left, top right, bottom right, bottom left.
    expect(onChange).toHaveBeenLastCalledWith([8, 8, 8, 0]);
  });

  it("keeps differing sides open, the toggle off with why, and sets one side alone", () => {
    const t = getTranslations("en-US").design as unknown as Record<string, string>;
    const onChange = vi.fn();
    render(<PartsField kind="side" label="Padding" values={[4, 8, 4, 8]} onChange={onChange} t={t} />);
    const toggle = screen.getByRole("button", { name: t.hidePerSide.replace("{label}", "padding") });
    expect(toggle.hasAttribute("disabled")).toBe(true);
    expect(toggle.parentElement?.getAttribute("data-tooltip")).toBe(t.valuesDiffer);
    const right = screen.getByLabelText(`Padding ${t.right.toLowerCase()}`);
    fireEvent.focus(right);
    fireEvent.change(right, { target: { value: "12" } });
    fireEvent.blur(right);
    expect(onChange).toHaveBeenLastCalledWith([4, 12, 4, 8]);
  });

  it("shows a value in another unit or a keyword as written and keeps what's typed that way", () => {
    const onChange = vi.fn();
    const onCss = vi.fn();
    const { container } = render(<NumInput label="Font size" value={24} unit="px" css="1.5rem" onCss={onCss} onChange={onChange} />);
    const input = screen.getByLabelText("Font size") as HTMLInputElement;
    expect(input.value).toBe("1.5rem");
    expect(container.textContent).not.toContain("px");
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(onCss).toHaveBeenLastCalledWith("2.5rem");
    fireEvent.change(input, { target: { value: "calc(100% - 24px)" } });
    fireEvent.blur(input);
    expect(onCss).toHaveBeenLastCalledWith("calc(100% - 24px)");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(20);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "nonsense" } });
    fireEvent.blur(input);
    expect(onCss).toHaveBeenCalledTimes(2);
  });

  it("scrubs a row's number by dragging its label, Shift ten steps at a time", () => {
    const onChange = vi.fn();
    render(
      <Row label="Width">
        <NumInput label="Width" value={100} step={1} onChange={onChange} />
      </Row>,
    );
    const label = screen.getByText("Width");
    fireEvent.pointerDown(label, { button: 0, clientX: 10, pointerId: 1 });
    fireEvent.pointerMove(label, { clientX: 30, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(110);
    fireEvent.pointerMove(label, { clientX: 30, shiftKey: true, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(200);
    fireEvent.pointerUp(label, { pointerId: 1 });
  });

  it("steps finely with Alt and the arrow keys", () => {
    const onChange = vi.fn();
    render(<NumInput label="Line height" value={1.2} step={0.05} onChange={onChange} />);
    fireEvent.keyDown(screen.getByLabelText("Line height"), { key: "ArrowUp", altKey: true });
    expect(onChange).toHaveBeenLastCalledWith(1.25);
  });

  it("gives a row a right-click menu: unset, edit as text, copy the declaration", async () => {
    const set = vi.fn();
    const unset = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <Row label="Size" css={{ decl: [["font-size", "16px"]], set, unset }}>
        <NumInput label="Size" value={16} onChange={() => {}} />
      </Row>,
    );
    fireEvent.contextMenu(screen.getByText("Size"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy declaration" }));
    expect(writeText).toHaveBeenCalledWith("font-size: 16px;");
    fireEvent.contextMenu(screen.getByText("Size"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit as text" }));
    const field = screen.getByDisplayValue("16px");
    fireEvent.change(field, { target: { value: "1.5rem" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
    expect(set).toHaveBeenCalledWith("1.5rem");
    fireEvent.contextMenu(screen.getByText("Size"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unset property" }));
    expect(unset).toHaveBeenCalled();
  });

  it("edits a color in the color editor: the design's colors, then a custom one", () => {
    const onChange = vi.fn();
    render(
      <DesignColors.Provider value={["#ff0000", "#00ff00"]}>
        <ColorField value="#000000" label="Fill" onChange={onChange} />
      </DesignColors.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fill" }));
    fireEvent.click(screen.getByRole("button", { name: "#00ff00" }));
    expect(onChange).toHaveBeenLastCalledWith("#00ff00");
    fireEvent.click(screen.getByRole("tab", { name: "Custom" }));
    const hex = screen.getByLabelText("Hex color");
    fireEvent.focus(hex);
    fireEvent.change(hex, { target: { value: "4A8FE4" } });
    fireEvent.blur(hex);
    expect(onChange).toHaveBeenLastCalledWith("#4a8fe4");
    fireEvent.keyDown(screen.getByRole("slider", { name: "Alpha" }), { key: "ArrowLeft", shiftKey: true });
    expect(onChange.mock.lastCall?.[0]).toMatch(/^#4a8fe4e6$|rgba\(74, 143, 228, 0\.9\)/);
  });

  it("picks a font: the design's first, then all, filtered by the search", () => {
    const onPick = vi.fn();
    render(
      <DesignFonts.Provider value={["Fraunces"]}>
        <FontField label="Font" value="Inter" onPick={onPick} />
      </DesignFonts.Provider>,
    );
    fireEvent.click(screen.getByLabelText("Font"));
    const items = screen.getAllByRole("menuitemradio").map((i) => i.textContent);
    expect(items[0]).toBe("Fraunces");
    expect(items.filter((x) => x === "Fraunces")).toHaveLength(1);
    const search = screen.getByPlaceholderText("Search fonts");
    fireEvent.change(search, { target: { value: "mono" } });
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual(["IBM Plex Mono", "JetBrains Mono", "Space Mono"]);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith("IBM Plex Mono");
  });
});
