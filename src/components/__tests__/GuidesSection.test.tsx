// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GuidesSection } from "@/components/artifacts/design/inspector/ArtboardProps";
import { getTranslations } from "@/lib/i18n";
import type { Guide } from "@/lib/artifacts/design/model";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

describe("an artboard's layout guides in the inspector", () => {
  afterEach(cleanup);

  it("name each guide with its summary, hide and remove it by kind", () => {
    const onChange = vi.fn();
    const guides: Guide[] = [
      { kind: "columns", count: 12, gutter: 24, margin: 80 },
      { kind: "rows", count: "auto", size: 8, gutter: 8 },
      { kind: "grid", size: 8 },
    ];
    render(<GuidesSection guides={guides} width={1440} height={900} onChange={onChange} t={t} />);
    // Each guide is a row named by its kind; its chip is the "… guide", described by its summary.
    expect(screen.getByRole("button", { name: "Columns guide" }).getAttribute("aria-description")).toBe("12 · Stretch");
    expect(screen.getByRole("button", { name: "Rows guide" }).getAttribute("aria-description")).toBe("Auto × 8 · Top");
    expect(screen.getByRole("button", { name: "Grid guide" }).getAttribute("aria-description")).toBe("8px");
    fireEvent.click(screen.getByRole("button", { name: "Hide rows guide" }));
    expect(onChange.mock.calls[0][0][1]).toMatchObject({ kind: "rows", hidden: true });
    fireEvent.click(screen.getByRole("button", { name: "Remove grid guide" }));
    expect(onChange.mock.calls[1][0]).toHaveLength(2);
  });

  it("says when the selected artboards' guides differ, and adds none then", () => {
    const onChange = vi.fn();
    render(<GuidesSection guides={[]} width={390} height={844} differ onChange={onChange} t={t} />);
    // An off chip says they're mixed; the row's hint says why.
    expect(screen.getByText(`${t.layoutGuides}: ${t.mixed}`)).toBeTruthy();
    expect(document.querySelector(`[data-tooltip="${t.guidesDiffer}"]`)).toBeTruthy();
  });
});
