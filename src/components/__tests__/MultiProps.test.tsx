// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MultiProps } from "@/components/artifacts/design/inspector/MultiProps";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import type { Commands } from "@/components/artifacts/design/commands";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const el = (w: number, fontSize: string, hasText = true) =>
  ({ id: String(w), tag: "p", kind: "text", hasText, rect: { x: 0, y: 0, w, h: 20 }, computed: { fontSize, backgroundColor: "rgba(0, 0, 0, 0)", opacity: "1", color: "rgb(0, 0, 0)", borderTopLeftRadius: "0px" } }) as unknown as ElementInfo;

describe("the properties of several elements together", () => {
  afterEach(cleanup);

  it("show the value they share, Mixed where they differ, and text rows when all are text", () => {
    const cmd = { elStyle: vi.fn(), align: vi.fn() } as unknown as Commands;
    render(<MultiProps els={[el(100, "16px"), el(120, "16px")]} cmd={cmd} t={t} />);
    expect(screen.getByText("2 texts")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: t.width }) as HTMLInputElement).placeholder).toBe(t.mixed);
    expect((screen.getByRole("textbox", { name: t.height }) as HTMLInputElement).value).toBe("20");
    expect((screen.getByRole("textbox", { name: t.fontSize }) as HTMLInputElement).value).toBe("16");
  });

  it("names them elements and leaves the text rows out when one isn't text", () => {
    const cmd = { elStyle: vi.fn(), align: vi.fn() } as unknown as Commands;
    render(<MultiProps els={[el(100, "16px"), el(100, "12px", false)]} cmd={cmd} t={t} />);
    expect(screen.getByText("2 elements")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: t.fontSize })).toBeNull();
  });
});
