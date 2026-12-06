// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ExportPicker } from "@/components/artifacts/design/ExportPicker";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const board = (id: string, title: string) => ({ id, kind: "artboard", title, x: 0, y: 0, w: 390, h: 844 }) as ArtboardItem;

describe("exporting a design from outside its canvas", () => {
  afterEach(cleanup);

  it("takes every artboard at first and exports the ones left ticked", async () => {
    const onExport = vi.fn();
    render(<ExportPicker format="png" boards={[board("a", "Home"), board("b", "Menu")]} onExport={onExport} onClose={vi.fn()} t={t} />);
    await act(async () => {});
    expect(screen.getByText(t.exportBoardsPng)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export 2 PNGs (.zip)" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Menu"));
    fireEvent.click(screen.getByRole("radio", { name: "1×" }));
    fireEvent.click(screen.getByRole("button", { name: "Export at 1×" }));
    expect(onExport).toHaveBeenCalledWith([board("a", "Home")], 1);
  });

  it("names a PDF's button by how many it takes, and can't export none", async () => {
    render(<ExportPicker format="pdf" boards={[board("a", "Home")]} onExport={vi.fn()} onClose={vi.fn()} t={t} />);
    await act(async () => {});
    expect(screen.getByText(t.exportBoardsPdf)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Home"));
    expect(screen.getByRole("button", { name: "Export 0 as PDF" }).hasAttribute("disabled")).toBe(true);
  });
});
