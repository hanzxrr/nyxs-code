// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ExportMenu } from "@/components/artifacts/design/ExportMenu";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const board = (over: Partial<ArtboardItem> = {}) => ({ id: "b", kind: "artboard", title: "Home", x: 0, y: 0, w: 1440, h: 900, ...over }) as ArtboardItem;
const anchor = { rect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 } as DOMRect, align: "start" as const };

describe("an artboard's export menu", () => {
  afterEach(cleanup);

  it("says each export's size and what it makes", () => {
    render(<ExportMenu anchor={anchor} board={board()} selectedCount={1} pageBoards={3} onExport={vi.fn()} onClose={vi.fn()} t={t} />);
    expect(screen.getByText("1440 × 900 px")).toBeTruthy();
    expect(screen.getByText("2880 × 1800 px")).toBeTruthy();
    expect(screen.getByText("One page at this artboard’s size")).toBeTruthy();
    expect(screen.getByText("3 artboards in order of canvas position")).toBeTruthy();
    expect(screen.getByText("All 3 artboards on this page, in a .zip")).toBeTruthy();
  });

  it("gives a flowing artboard its full length and paper pages, and turns off a PNG past the limits", () => {
    render(<ExportMenu anchor={anchor} board={board({ print: "flow", w: 8000, h: 8000 })} selectedCount={1} onExport={vi.fn()} onClose={vi.fn()} t={t} />);
    expect(screen.getByText("8000 px wide, full length")).toBeTruthy();
    expect(screen.getByText(/Paginated onto/)).toBeTruthy();
    // 8000 × 8000 × 2² is past 120 million pixels.
    expect(screen.getByText("16000 × 16000 — too large")).toBeTruthy();
  });
});
