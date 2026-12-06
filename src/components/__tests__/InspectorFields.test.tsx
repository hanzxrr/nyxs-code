// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ColorField, FontField, NumInput, Row } from "@/components/artifacts/design/inspector/fields";
import { DesignColors, DesignFonts } from "@/lib/artifacts/design/designColors";

// jsdom has no PointerEvent: without it a pointer event carries no clientX.
if (!("PointerEvent" in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};

describe("inspector fields", () => {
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

  it("gives a row Claude's right-click menu: unset, edit as text, copy the declaration", async () => {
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

  it("edits a color in Claude's editor: the design's colors, then a custom one", () => {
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
