// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IconRadios } from "@/components/artifacts/design/DesignToolbar";
import { StrokeWidthIcon } from "@/components/artifacts/design/SelectionStrip";

describe("the pencil's drawing options", () => {
  afterEach(cleanup);

  it("are radio groups with one tab stop whose arrows pick the next option", () => {
    const onChange = vi.fn();
    render(<IconRadios label="Thickness" options={[1, 2, 4, 8].map((w) => ({ value: String(w), label: `${w} pixels`, icon: <StrokeWidthIcon width={w} /> }))} value="2" onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Thickness" });
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("4");
    fireEvent.keyDown(group, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("1");
  });

  it("draw the thickness as a stroke-width icon, inset by half the width", () => {
    const { container } = render(<StrokeWidthIcon width={8} />);
    const path = container.querySelector("path")!;
    expect(path.getAttribute("d")).toBe("M4 8H12");
    expect(path.getAttribute("stroke-width")).toBe("8");
  });
});
