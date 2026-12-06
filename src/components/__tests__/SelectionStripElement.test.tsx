// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SelectionStrip } from "@/components/artifacts/design/SelectionStrip";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import type { ShapeItem } from "@/lib/artifacts/design/model";
import type { Commands } from "@/components/artifacts/design/commands";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
// jsdom has no matchMedia (the bar asks whether the pointer is coarse).
window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;

function el(over: Partial<ElementInfo>): ElementInfo {
  return {
    id: "e1",
    tag: "div",
    kind: "box",
    text: "",
    fullText: "",
    inline: "",
    attrs: {},
    elementId: "",
    href: "",
    hasText: false,
    locked: false,
    rect: { x: 0, y: 0, w: 100, h: 20 },
    computed: { fontSize: "16px", fontWeight: "400", color: "rgb(0, 0, 0)", backgroundColor: "rgba(0, 0, 0, 0)", borderTopWidth: "0px", borderTopStyle: "none" },
    inherited: null,
    path: [],
    parentDisplay: "block",
    parentDirection: "row",
    index: 0,
    siblings: 1,
    children: 0,
    ...over,
  } as ElementInfo;
}

function strip(element: ElementInfo) {
  const cmd = { elStyle: vi.fn(), elAction: vi.fn(), pageColors: vi.fn(async () => ["#2a78d6", "#f6f4ef"]) } as unknown as Commands;
  render(
    <SelectionStrip
      box={{ x: 100, y: 200, w: 100, h: 20 }}
      view={{ x: 0, y: 0, zoom: 1 }}
      area={{ w: 1000, h: 800 }}
      item={null}
      element={element}
      editing={false}
      scaling={false}
      onScaleDone={() => {}}
      cmd={cmd}
      onPatch={() => {}}
      onComment={() => {}}
      onProperties={() => {}}
      t={t}
    />,
  );
  return cmd;
}

describe("the floating bar of an element in an artboard", () => {
  afterEach(cleanup);

  it("gives a line its stroke color and line style, and no fill", () => {
    strip(el({ tag: "line", kind: "line", computed: { stroke: "rgb(0, 0, 0)", strokeDasharray: "6 4" } }));
    expect(screen.queryByRole("button", { name: t.fillColor })).toBeNull();
    expect(screen.getByRole("button", { name: t.strokeColor })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.lineStyle })).toBeTruthy();
  });

  it("gives a rule its stroke color but no line style", () => {
    strip(el({ tag: "hr", kind: "line", computed: { borderTopColor: "rgb(0, 0, 0)" } }));
    expect(screen.getByRole("button", { name: t.strokeColor })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.lineStyle })).toBeNull();
  });

  it("says an SVG stroke outlines the whole shape, and dashes it 6 4", () => {
    const cmd = strip(el({ tag: "svg", kind: "vector", attrs: { "stroke-width": "2" }, computed: { fill: "none", stroke: "rgb(0, 0, 0)", strokeWidth: "2" } }));
    fireEvent.click(screen.getByRole("button", { name: t.stroke }));
    expect(screen.getByText(t.svgStrokeOutline)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.dashed }));
    expect(cmd.elAction).toHaveBeenCalledWith("attrs", { stroke: "rgb(0, 0, 0)", "stroke-dasharray": "6 4" });
  });

  it("gives a drawing without a stroke an ink stroke 2px wide once a style is picked, its color waiting till then", () => {
    const cmd = strip(el({ tag: "svg", kind: "vector", computed: { fill: "none", stroke: "none", strokeWidth: "1px" } }));
    fireEvent.click(screen.getByRole("button", { name: t.stroke }));
    expect(screen.getByRole("button", { name: t.noStroke }).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(`[data-tooltip="${t.pickStrokeStyleFirst}"]`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.dotted }));
    expect(cmd.elAction).toHaveBeenCalledWith("attrs", { stroke: "#141413", "stroke-dasharray": "1 3", "stroke-width": "2" });
  });

  it("fills a box from the bar with the page's colors, or a gradient", async () => {
    const cmd = strip(el({}));
    fireEvent.click(screen.getByRole("button", { name: t.fillColor }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "#2a78d6" }));
    expect(cmd.elStyle).toHaveBeenCalledWith({ backgroundColor: "#2a78d6", backgroundImage: null });
    fireEvent.click(screen.getByRole("button", { name: t.fillColor }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: t.gradient }));
    expect(cmd.elStyle).toHaveBeenCalledWith({ backgroundImage: expect.stringContaining("linear-gradient(") });
  });

  it("turns a text's tools off, saying why, when its script writes it or its text is further in", () => {
    strip(el({ tag: "p", kind: "text", hasText: true, text: "6:13:47", fullText: "6:13:47", bound: true }));
    expect(document.querySelector(`[data-tooltip="${t.textBoundToScript}"]`)?.getAttribute("aria-disabled")).toBe("true");
    cleanup();
    strip(el({ tag: "button", kind: "frame", hasText: false, textInside: true, text: "OK", fullText: "" }));
    expect(document.querySelector(`[data-tooltip="${t.textNotInline}"]`)).toBeTruthy();
    cleanup();
    strip(el({ tag: "p", kind: "text", hasText: true, text: "Hola", fullText: "Hola" }));
    expect(document.querySelector('[aria-disabled="true"]')).toBeNull();
  });

  it("gives a plain text no box tools, and a picture only its corners", () => {
    strip(el({ tag: "p", kind: "text", hasText: true, text: "Hola", fullText: "Hola" }));
    expect(screen.queryByRole("button", { name: t.cornerRadius })).toBeNull();
    expect(screen.queryByRole("button", { name: t.spacing })).toBeNull();
    cleanup();
    strip(el({ tag: "img", kind: "image" }));
    expect(screen.getByRole("button", { name: t.cornerRadius })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.border })).toBeNull();
    expect(screen.queryByRole("button", { name: t.spacing })).toBeNull();
  });

  it("names a linked text's link button after its address", () => {
    strip(
      el({
        tag: "a",
        kind: "text",
        hasText: true,
        text: "Docs",
        fullText: "Docs",
        href: "https://example.com",
        computed: { fontSize: "16px", fontWeight: "400", color: "rgb(0, 0, 0)", backgroundColor: "rgba(0, 0, 0, 0)", borderTopWidth: "0px", textAlign: "left" },
      }),
    );
    const link = screen.getByRole("button", { name: t.link });
    expect(link.getAttribute("data-tooltip")).toBe("Edit the link (https://example.com)");
    expect(link.getAttribute("aria-pressed")).toBe("true");
  });

  it("folds what doesn't fit behind More tools, and opens it there", async () => {
    // jsdom lays nothing out: each piece is 32 px wide, 36 apart, and the bar too wide.
    const proto = HTMLElement.prototype;
    const saved = ["offsetWidth", "offsetLeft", "scrollWidth"].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)] as const);
    Object.defineProperty(proto, "offsetWidth", { configurable: true, get: () => 32 });
    Object.defineProperty(proto, "offsetLeft", {
      configurable: true,
      get(this: HTMLElement) {
        return this.parentElement ? [...this.parentElement.children].indexOf(this) * 36 : 0;
      },
    });
    Object.defineProperty(proto, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.children.length * 36;
      },
    });
    try {
      const cmd = { elStyle: vi.fn(), elAction: vi.fn() } as unknown as Commands;
      render(
        <SelectionStrip
          box={{ x: 10, y: 200, w: 100, h: 20 }}
          view={{ x: 0, y: 0, zoom: 1 }}
          area={{ w: 216, h: 800 }}
          item={null}
          element={el({})}
          editing={false}
          scaling={false}
          onScaleDone={() => {}}
          cmd={cmd}
          onPatch={() => {}}
          onComment={() => {}}
          onProperties={() => {}}
          t={t}
        />,
      );
      await act(async () => {});
      const more = screen.getByRole("button", { name: t.moreTools });
      expect(screen.queryByRole("button", { name: t.properties })).toBeNull();
      fireEvent.click(more);
      expect(screen.getByRole("group", { name: t.moreTools })).toBeTruthy();
      expect(screen.getByRole("button", { name: t.properties })).toBeTruthy();
    } finally {
      for (const [k, d] of saved) if (d) Object.defineProperty(proto, k, d);
    }
  });
});

describe("the floating bar of a picture, video or link card on the canvas", () => {
  afterEach(cleanup);
  const piece = (over: Partial<ShapeItem>, extra: { onCrop?: () => void } = {}) =>
    render(
      <SelectionStrip
        box={{ x: 100, y: 200, w: 100, h: 80 }}
        view={{ x: 0, y: 0, zoom: 1 }}
        area={{ w: 1000, h: 800 }}
        item={{ kind: "shape", id: "p1", shape: "image", color: "default", x: 100, y: 200, w: 100, h: 80, ...over } as ShapeItem}
        element={null}
        editing={false}
        scaling={false}
        onScaleDone={() => {}}
        cmd={{} as Commands}
        onPatch={() => {}}
        onComment={() => {}}
        onProperties={() => {}}
        onCrop={extra.onCrop}
        t={t}
      />,
    );

  it("gives a picture its crop, and no corners", () => {
    const onCrop = vi.fn();
    piece({ shape: "image" }, { onCrop });
    expect(screen.queryByRole("button", { name: t.cornerRadius })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.cropWord }));
    expect(onCrop).toHaveBeenCalled();
  });

  it("gives a video play, its cover, its crop and corners", () => {
    piece({ shape: "video" });
    expect(screen.getByRole("button", { name: t.playVideo })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.setCoverImage })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.cropWord })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.cornerRadius })).toBeTruthy();
  });

  it("opens a link card's artifact", () => {
    piece({ shape: "link", href: "nyxs://artifact/a1" });
    expect(screen.getByRole("button", { name: t.open }).getAttribute("data-tooltip")).toBe(t.openCardTip);
  });
});
