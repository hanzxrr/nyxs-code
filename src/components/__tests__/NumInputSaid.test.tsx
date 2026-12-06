// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NumInput } from "@/components/artifacts/design/inspector/fields";

const type = (v: string) => {
  const input = screen.getByLabelText("Width") as HTMLInputElement;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: v } });
  fireEvent.blur(input);
};

describe("a number field's messages", () => {
  afterEach(cleanup);

  it("says when a value is held at its limit", () => {
    const onChange = vi.fn();
    render(<NumInput label="Width" value={10} min={0} max={100} unit="px" onChange={onChange} />);
    type("400");
    expect(onChange).toHaveBeenCalledWith(100);
    expect(screen.getByText("Changed to 100. Width can’t go higher.")).toBeTruthy();
  });

  it("drops a minus sign the field doesn't take", () => {
    const onChange = vi.fn();
    render(<NumInput label="Width" value={10} min={0} unit="px" onChange={onChange} />);
    type("-12");
    expect(onChange).toHaveBeenCalledWith(12);
    expect(screen.getByText("Minus sign ignored. Width doesn’t take negative numbers.")).toBeTruthy();
  });

  it("keeps the value when the text isn't a number", () => {
    const onChange = vi.fn();
    render(<NumInput label="Width" value={10} unit="px" onChange={onChange} />);
    type("wide");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("Nothing changed. Width takes a number in px.")).toBeTruthy();
  });
});
