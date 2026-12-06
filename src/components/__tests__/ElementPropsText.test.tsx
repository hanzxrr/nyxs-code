// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ElementProps } from "@/components/artifacts/design/inspector/ElementProps";
import type { Commands } from "@/components/artifacts/design/commands";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

const el = (computed: Record<string, string> = {}, over: Partial<ElementInfo> = {}): ElementInfo => ({
  id: "n1",
  tag: "p",
  kind: "text",
  text: "Hola",
  fullText: "Hola",
  inline: "",
  attrs: {},
  elementId: "",
  href: "",
  hasText: true,
  locked: false,
  rect: { x: 0, y: 0, w: 100, h: 20 },
  computed: { display: "block", position: "static", fontSize: "16px", fontFamily: "Inter", fontWeight: "400", lineHeight: "normal", letterSpacing: "normal", color: "rgb(0, 0, 0)", textAlign: "left", textTransform: "none", textDecorationLine: "none", flexDirection: "row", ...computed },
  inherited: null,
  path: [],
  parentDisplay: "block",
  parentDirection: "row",
  index: 0,
  siblings: 1,
  children: 0,
  ...over,
});

const cmd = () => ({ elStyle: vi.fn(), elAction: vi.fn(), align: vi.fn(), loadFont: vi.fn() }) as unknown as Commands & { elStyle: ReturnType<typeof vi.fn> };

describe("a text element's long-tail rows", () => {
  afterEach(cleanup);

  it("keeps Emphasis and Case behind the Text section's + until they're set", () => {
    render(<ElementProps el={el()} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.queryByLabelText(t.underline)).toBeNull();
    expect(screen.queryByText(t.textCase)).toBeNull();
  });

  it("shows Emphasis when the text is underlined, and toggles strikethrough beside it", () => {
    const c = cmd();
    render(<ElementProps el={el({ textDecorationLine: "underline" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByLabelText(t.underline).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByLabelText(t.strikethrough));
    expect(c.elStyle).toHaveBeenCalledWith({ textDecorationLine: "underline line-through" });
  });

  it("shows Case when the text is transformed", () => {
    render(<ElementProps el={el({ textTransform: "uppercase" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.textCase)).toBeTruthy();
  });
});

describe("the sections of lists, rules and form controls", () => {
  afterEach(cleanup);

  it("gives a rule its thickness, color and style, Double among them", () => {
    render(<ElementProps el={el({ borderTopWidth: "2px", borderTopStyle: "solid", borderTopColor: "rgb(0, 0, 0)" }, { tag: "hr", hasText: false, fullText: "", text: "" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.dividerSection)).toBeTruthy();
    expect(screen.getByLabelText(t.thickness)).toBeTruthy();
  });

  it("sets a checkbox checked as an attribute, and gives it no placeholder", () => {
    const c = cmd();
    render(<ElementProps el={el({}, { tag: "input", attrs: { type: "checkbox" }, hasText: false, fullText: "", text: "" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.controlSection)).toBeTruthy();
    expect(screen.queryByLabelText(t.placeholderRow)).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: t.checkedRow }));
    expect(c.elAction).toHaveBeenCalledWith("attr", { name: "checked", value: "checked" });
  });
});

describe("a text's shadows", () => {
  afterEach(cleanup);

  it("casts a bare text's drop shadow from its letters, and has no inner shadow for it", () => {
    const c = cmd();
    render(<ElementProps el={el({ backgroundColor: "rgba(0, 0, 0, 0)", borderTopWidth: "0px" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    fireEvent.click(screen.getByLabelText(t.addToEffects));
    expect(screen.queryByRole("menuitem", { name: t.textShadow })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: t.dropShadow }));
    expect(c.elStyle).toHaveBeenCalledWith({ textShadow: "0 1px 3px #00000033" });
  });

  it("casts a filled text's drop shadow from its box, with Text shadow one more choice", () => {
    const c = cmd();
    render(<ElementProps el={el({ backgroundColor: "rgb(200, 218, 244)", borderTopWidth: "0px" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    fireEvent.click(screen.getByLabelText(t.addToEffects));
    fireEvent.click(screen.getByRole("menuitem", { name: t.textShadow }));
    expect(c.elStyle).toHaveBeenCalledWith({ textShadow: "0 1px 3px #00000033" });
    fireEvent.click(screen.getByLabelText(t.addToEffects));
    fireEvent.click(screen.getByRole("menuitem", { name: t.dropShadow }));
    expect(c.elStyle).toHaveBeenCalledWith({ boxShadow: "0 2px 8px 0 #00000033" });
  });
});

describe("a text's contrast", () => {
  afterEach(cleanup);

  it("reads it on the fill behind the text, and says nothing when that can't be told", () => {
    render(<ElementProps el={el({ color: "rgb(255, 255, 255)" }, { behind: "rgb(0, 0, 0)" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.goodContrast)).toBeTruthy();
    cleanup();
    render(<ElementProps el={el({ color: "rgb(255, 255, 255)" }, { behind: null })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.queryByText(t.goodContrast)).toBeNull();
    expect(screen.queryByText(t.poorContrast)).toBeNull();
  });

  it("asks a large text for 3:1 and a small one for 4.5:1", () => {
    // #949494 on white is about 3.0:1.
    render(<ElementProps el={el({ color: "rgb(148, 148, 148)", fontSize: "24px" }, { behind: "rgb(255, 255, 255)" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.goodContrast)).toBeTruthy();
    cleanup();
    render(<ElementProps el={el({ color: "rgb(148, 148, 148)", fontSize: "16px" }, { behind: "rgb(255, 255, 255)" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.getByText(t.poorContrast)).toBeTruthy();
  });
});

describe("the effects' long tail", () => {
  afterEach(cleanup);

  it("adds a transform from the +, and shows a moved element's five fields in one row", () => {
    const c = cmd();
    render(<ElementProps el={el({ transform: "none" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    fireEvent.click(screen.getByLabelText(t.addToEffects));
    fireEvent.click(screen.getByRole("menuitem", { name: t.transform }));
    expect(c.elStyle).toHaveBeenCalledWith({ transform: "translate(0px, 0px)" });
    cleanup();
    render(<ElementProps el={el({ transform: "matrix(1, 0, 0, 1, 10, 20)" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect((screen.getByLabelText(t.moveX) as HTMLInputElement).value).toBe("10");
    expect(screen.getByLabelText(t.scaleY)).toBeTruthy();
  });

  it("edits a skewed transform as text, and a filter past a single blur as written", () => {
    render(<ElementProps el={el({ transform: "matrix(1, 0, 0.5, 1, 0, 0)", filter: "blur(2px) brightness(1.2)" }, { inline: "transform: skewX(26.57deg)" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect((screen.getByLabelText(t.transform) as HTMLInputElement).value).toBe("skewX(26.57deg)");
    expect((screen.getByLabelText(t.filterRow) as HTMLInputElement).value).toBe("blur(2px) brightness(1.2)");
    expect(screen.queryByLabelText(t.layerBlur)).toBeNull();
  });
});

describe("a grid's child", () => {
  afterEach(cleanup);
  const child = (computed: Record<string, string>) => el(computed, { tag: "div", hasText: false, fullText: "", text: "", parentDisplay: "grid" });

  it("shows its cell only when a line is fixed, and spans each axis as one shorthand", () => {
    const c = cmd();
    render(<ElementProps el={child({ gridColumnStart: "auto", gridColumnEnd: "auto", gridRowStart: "auto", gridRowEnd: "auto" })} cmd={c} ground="#fff" onExport={vi.fn()} t={t} />);
    expect(screen.queryByLabelText(t.cellColumn)).toBeNull();
    fireEvent.change(screen.getByLabelText(t.columnSpan), { target: { value: "3" } });
    fireEvent.blur(screen.getByLabelText(t.columnSpan));
    expect(c.elStyle).toHaveBeenCalledWith({ gridColumn: "span 3" });
    cleanup();
    render(<ElementProps el={child({ gridColumnStart: "2", gridColumnEnd: "span 2", gridRowStart: "auto", gridRowEnd: "auto" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect((screen.getByLabelText(t.cellColumn) as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText(t.columnSpan) as HTMLInputElement).value).toBe("2");
  });
});

describe("a grid's tracks", () => {
  afterEach(cleanup);

  it("shows a track list of its own as written, and counts for equal tracks", () => {
    const grid = { display: "grid", gridTemplateColumns: "160px 230px", gridTemplateRows: "40px", gap: "8px" };
    render(<ElementProps el={el(grid, { tag: "div", hasText: false, fullText: "", text: "", children: 2, inline: "display: grid; grid-template-columns: 160px 1fr" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect((screen.getByLabelText(t.columns) as HTMLInputElement).value).toBe("160px 1fr");
    cleanup();
    render(<ElementProps el={el(grid, { tag: "div", hasText: false, fullText: "", text: "", children: 2, inline: "display: grid; grid-template-columns: repeat(2, minmax(0, 1fr))" })} cmd={cmd()} ground="#fff" onExport={vi.fn()} t={t} />);
    expect((screen.getByLabelText(t.columns) as HTMLInputElement).value).toBe("2");
  });
});
