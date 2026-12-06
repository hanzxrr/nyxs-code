import { describe, expect, it } from "vitest";
import { defaultDesign, nextBoardName, nextBoardSpot, noteMetrics, dashArray, type DesignDoc, type ShapeItem, type NoteItem } from "@/lib/artifacts/design/model";
import {
  commentTooLong,
  addPage,
  alignItems,
  deletePage,
  duplicateItems,
  flipItems,
  groupItems,
  groupOf,
  movePage,
  movePageTo,
  newArtboard,
  orderEdge,
  pageOf,
  pasteItems,
  removeFill,
  removeItems,
  renamePage,
  reorderItems,
  swapBlocker,
  swapFillStroke,
  toggleLock,
  ungroupItems,
  addComment,
  replyToComment,
} from "@/lib/artifacts/design/ops";
import { boxFrom, fitStroke, pathBounds, snap45, snapBox } from "@/lib/artifacts/design/geometry";
import { buildPdf, flowCuts, flowPages } from "@/lib/artifacts/design/pdf";
import { codeOf, parseCode } from "@/lib/artifacts/design/code";
import { guideBands } from "@/lib/artifacts/design/guides";
import { contrast, parseColor, readableShade } from "@/lib/artifacts/design/colors";
import { fitView, stepZoom, wheelZoom } from "@/lib/artifacts/design/viewport";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";

const rect = (id: string, x: number, y: number, extra: Partial<ShapeItem> = {}): ShapeItem => ({ kind: "shape", id, shape: "rect", x, y, w: 100, h: 50, color: "default", ...extra });
const note = (id: string, x: number, y: number): NoteItem => ({ kind: "note", id, style: "note", x, y, w: 240, h: 40, text: "hi", size: 14, color: "default", fill: "default" });

function doc(...items: DesignDoc["pages"][0]["items"]): DesignDoc {
  const d = defaultDesign("T");
  return { ...d, pages: [{ ...d.pages[0], items: [...d.pages[0].items, ...items] }] };
}
const items = (d: DesignDoc) => pageOf(d, "page-1")!.items;

describe("design model", () => {
  it("names artboards and places new ones right of the rest, 80 px apart", () => {
    const d = doc();
    expect(nextBoardName(d)).toBe("Artboard 1");
    expect(nextBoardSpot(items(d))).toEqual({ x: 1440 + 80, y: 0 });
    const b = newArtboard(d, "page-1");
    expect(b).toMatchObject({ title: "Artboard 1", x: 1520, y: 0, w: 800, h: 600, source: "board" });
    expect(newArtboard(d, "page-1", { x: 5, y: 5, w: 50, h: 9000 })).toMatchObject({ w: 120, h: 8000 });
  });

  it("sizes notes: padding and line height follow the size", () => {
    expect(noteMetrics(14, "note")).toMatchObject({ px: 12, py: 10, lh: 1.45, minH: 40 });
    expect(noteMetrics(72, "title1")).toMatchObject({ px: 0, py: 0, tracking: "-0.02em" });
    expect(dashArray("dashed", 4)).toBe("12 12");
    expect(dashArray("dotted", 2)).toBe("1 5");
    expect(dashArray("solid", 2)).toBeUndefined();
  });
});

describe("design ops", () => {
  it("duplicates objects 16 px on and artboards to the right with a numbered title", () => {
    const d = doc(rect("r", 10, 10));
    const r = duplicateItems(d, "page-1", ["r", "main"]);
    const added = items(r.doc).filter((i) => r.ids.includes(i.id));
    expect(added).toHaveLength(2);
    expect(added.find((i) => i.kind === "shape")).toMatchObject({ x: 26, y: 26 });
    const board = added.find((i) => i.kind === "artboard");
    expect(board).toMatchObject({ x: 1520, title: "T 2", source: "board" });
    expect(r.boards).toEqual([{ from: "main", to: board!.id }]);
  });

  it("pastes centred on a point", () => {
    const d = doc();
    const r = pasteItems(d, "page-1", [rect("r", 0, 0)], { at: { x: 500, y: 500 } });
    expect(items(r.doc).find((i) => i.id === r.ids[0])).toMatchObject({ x: 450, y: 475 });
  });

  it("orders, groups, locks and removes", () => {
    let d = doc(rect("a", 0, 0), rect("b", 0, 0), rect("c", 0, 0));
    d = reorderItems(d, "page-1", ["a"], "front");
    expect(items(d).map((i) => i.id)).toEqual(["main", "b", "c", "a"]);
    expect(orderEdge(items(d), ["a"])).toEqual({ front: true, back: false });
    d = reorderItems(d, "page-1", ["a"], "backward");
    expect(items(d).map((i) => i.id)).toEqual(["main", "b", "a", "c"]);
    d = groupItems(d, "page-1", ["a", "b"]);
    expect(groupOf(items(d), "a").sort()).toEqual(["a", "b"]);
    d = ungroupItems(d, "page-1", ["a", "b"]);
    expect(groupOf(items(d), "a")).toEqual(["a"]);
    d = toggleLock(d, "page-1", ["c"]);
    expect(items(d).find((i) => i.id === "c")?.locked).toBe(true);
    d = toggleLock(d, "page-1", ["c"]);
    expect(items(d).find((i) => i.id === "c")?.locked).toBeUndefined();
    d = { ...d, cover: "main" };
    d = removeItems(d, "page-1", ["main"]);
    expect(d.cover).toBeUndefined();
  });

  it("flips lines end for end and shapes in place", () => {
    const line: ShapeItem = { kind: "shape", id: "l", shape: "line", x: 0, y: 0, w: 0, h: 0, x2: 100, y2: 20, color: "default" };
    const d = flipItems(doc(line, rect("r", 0, 0)), "page-1", ["l"], "h");
    expect(items(d).find((i) => i.id === "l")).toMatchObject({ x: 100, y: 0, x2: -100, y2: 20 });
    const d2 = flipItems(doc(rect("r", 0, 0)), "page-1", ["r"], "v");
    expect(items(d2).find((i) => i.id === "r")).toMatchObject({ flipY: true });
  });

  it("swaps fill and stroke on shapes only, and takes the fill off", () => {
    expect(swapBlocker([note("n", 0, 0)])).toBe("kind");
    let d = swapFillStroke(doc(rect("r", 0, 0)), "page-1", ["r"], () => "#b6b0a7");
    expect((items(d).find((i) => i.id === "r") as ShapeItem).css).toMatchObject({ background: "transparent", "border-color": "#b6b0a7", "border-style": "solid" });
    d = swapFillStroke(d, "page-1", ["r"], () => "#b6b0a7");
    expect((items(d).find((i) => i.id === "r") as ShapeItem).css).toMatchObject({ background: "#b6b0a7" });
    d = removeFill(d, "page-1", ["r"]);
    expect((items(d).find((i) => i.id === "r") as ShapeItem).css?.background).toBe("transparent");
  });

  it("aligns two or more to their shared box", () => {
    const d = alignItems(doc(rect("a", 0, 0), rect("b", 300, 100)), "page-1", ["a", "b"], "right");
    expect(items(d).filter((i) => i.kind === "shape").map((i) => i.x)).toEqual([300, 300]);
  });

  it("adds, renames, moves and deletes pages, never the last one", () => {
    const d = doc();
    const r = addPage(d)!;
    expect(r.doc.pages.map((p) => p.name)).toEqual(["Page 1", "Page 2"]);
    expect(pageOf(r.doc, r.pageId)!.items[0]).toMatchObject({ kind: "artboard", title: "Artboard 1", w: 800, h: 600 });
    expect(renamePage(r.doc, r.pageId, "  Hola  ").pages[1].name).toBe("Hola");
    expect(movePage(r.doc, r.pageId, -1).pages[0].id).toBe(r.pageId);
    const three = addPage(r.doc)!.doc;
    expect(movePageTo(three, "page-1", 2).pages.map((p) => p.name)).toEqual(["Page 2", "Page 3", "Page 1"]);
    expect(movePageTo(three, three.pages[2].id, 0).pages.map((p) => p.name)).toEqual(["Page 3", "Page 1", "Page 2"]);
    expect(movePageTo(three, "page-1", 0)).toBe(three);
    expect(deletePage(r.doc, r.pageId)?.next).toBe("page-1");
    expect(deletePage(d, "page-1")).toBeNull();
  });

  it("keeps comments with their replies, reopening on a reply", () => {
    const r = addComment(doc(), { pageId: "page-1", x: 1, y: 2, label: "T", text: "Más grande", author: "user" })!;
    const resolved = { ...r.doc, comments: r.doc.comments.map((c) => ({ ...c, resolved: true })) };
    const d = replyToComment(resolved, r.id, "Hecho");
    expect(d.comments[0]).toMatchObject({ resolved: false, replies: [{ text: "Hecho" }] });
  });
});

describe("design geometry", () => {
  it("fits a pencil stroke to curves that start and end at its ends", () => {
    const pts: [number, number][] = Array.from({ length: 40 }, (_, i) => [i * 5, Math.sin(i / 4) * 30]);
    const d = fitStroke(pts, 1.25);
    expect(d.startsWith("M0 0")).toBe(true);
    expect(d).toContain(" C");
    const b = pathBounds(d);
    expect(b.x).toBeCloseTo(0, 0);
    expect(b.w).toBeGreaterThan(190);
  });

  it("holds lines to 45° and snaps boxes to edges within the threshold", () => {
    const [x, y] = snap45(0, 0, 100, 10);
    expect(y).toBeCloseTo(0, 5);
    expect(x).toBeCloseTo(Math.hypot(100, 10), 5);
    const s = snapBox({ x: 103, y: 0, w: 50, h: 50 }, [{ x: 0, y: 200, w: 100, h: 50 }], 8);
    expect(s.dx).toBe(-3);
    expect(s.guides[0]).toMatchObject({ axis: "x", at: 100 });
    expect(snapBox({ x: 130, y: 0, w: 50, h: 50 }, [{ x: 0, y: 200, w: 100, h: 50 }], 8).dx).toBe(0);
    expect(boxFrom(10, 10, 0, 0)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });

  it("snaps to equal spacing between and past neighbours, with gap markers", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    const b = { x: 300, y: 0, w: 100, h: 100 };
    // A 100-wide box between them sits with 50 on each side.
    const mid = snapBox({ x: 153, y: 10, w: 100, h: 80 }, [a, b], 8);
    expect(mid.dx).toBe(-3);
    expect(mid.guides.filter((g) => g.gap != null).map((g) => [g.from, g.to, g.gap])).toEqual([
      [100, 150, 50],
      [250, 300, 50],
    ]);
    // Past the pair, at the pair's own gap (200).
    expect(snapBox({ x: 604, y: 0, w: 50, h: 50 }, [a, b], 8).dx).toBe(-4);
    // Neighbours outside its band don't count.
    expect(snapBox({ x: 153, y: 500, w: 100, h: 80 }, [a, b], 8).guides.some((g) => g.gap != null)).toBe(false);
  });

  it("zooms by steps and fits within 48 px, at most 200 %", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(8, 1)).toBe(8);
    expect(wheelZoom(1, -1000)).toBe(1.25);
    expect(fitView({ x: 0, y: 0, w: 10, h: 10 }, 1000, 1000).zoom).toBe(2);
  });
});

describe("design exports and panels", () => {
  it("writes a PDF with one page per picture", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = buildPdf([
      { jpeg, px: { w: 1, h: 1 }, pt: { w: 612, h: 792 } },
      { jpeg, px: { w: 1, h: 1 }, pt: { w: 612, h: 792 } },
    ]);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
  });

  it("lays invisible text and clickable links over a PDF page", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = buildPdf([{ jpeg, px: { w: 1, h: 1 }, pt: { w: 600, h: 800 }, text: [{ x: 10, y: 20, w: 40, h: 12, size: 10, text: "Hola ñ" }], links: [{ x: 10, y: 20, w: 40, h: 12, href: "https://a.b/c(d)" }] }]);
    const text = new TextDecoder("latin1").decode(bytes);
    // Render mode 3 (not painted), the text as UTF-16, readable through the identity CMap.
    expect(text).toContain("3 Tr /F1 10 Tf");
    expect(text).toContain("<0048006f006c0061002000f1> Tj");
    expect(text).toContain("/ToUnicode");
    expect(text).toContain("/Subtype /Link /Rect [10 768 50 780]");
    expect(text).toContain("/URI (https://a.b/c\\(d\\))");
    // Every object sits where the xref says.
    const at = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(text)!;
    at[2]
      .trim()
      .split("\n")
      .slice(1)
      .forEach((row, i) => expect(text.slice(Number(row.slice(0, 10)), Number(row.slice(0, 10)) + String(i + 1).length + 6)).toBe(`${i + 1} 0 obj`));
  });

  it("takes a comment of up to 4096 bytes of UTF-8", () => {
    expect(commentTooLong("a".repeat(4096))).toBe(false);
    // "é" is two bytes.
    expect(commentTooLong("é".repeat(2049))).toBe(true);
  });

  it("cuts a flowing artboard into Letter pages with a 5 % margin at each cut", () => {
    const pages = flowPages(816, 2500, "letter");
    expect(pages.map((p) => p.y)).toEqual([0, 1003, 1953]);
    expect(pages.map((p) => p.at)).toEqual([0, 53, 53]);
    expect(pages.map((p) => Math.round(p.h))).toEqual([1003, 950, 547]);
  });

  it("moves a cut up above a picture or a line it would split, and after a heading's group", () => {
    // A picture across the first cut (at 1003) moves it to the picture's top.
    expect(flowCuts([[900, 1100]], 2500, 1056, 100, 53)[1]).toBe(900);
    // A span taller than a page can't be kept whole: the cut stays.
    expect(flowCuts([[100, 2000]], 2500, 1056, 100, 53)[1]).toBe(1003);
    // A heading with what follows moves the cut up when that costs at most a quarter page.
    expect(flowCuts([], 2500, 1056, 100, 53, [[950, 1020]])[1]).toBe(950);
    expect(flowCuts([], 2500, 1056, 100, 53, [[600, 1020]])[1]).toBe(1003);
  });

  it("reads the Code tab back, or the line that fails", () => {
    const el = { inline: "color: red; padding: 4px", attrs: { id: "hero", href: "#x" } } as unknown as ElementInfo;
    const text = codeOf(el);
    expect(text).toBe("color: red;\npadding: 4px;\n\n@id: hero\n@href: #x");
    expect(parseCode(text)).toEqual({ css: "color: red; padding: 4px", attrs: { id: "hero", href: "#x" } });
    expect(parseCode("color red")).toMatchObject({ line: 1, error: "expectedNameValue" });
    expect(parseCode("a: b\n@onclick: x")).toMatchObject({ line: 2, error: "attrNotHere", name: "onclick" });
  });

  it("checks each Code tab line, and keeps @class", () => {
    const el = { inline: "", attrs: { class: "card", "data-dc-tpl": "x" } } as unknown as ElementInfo;
    expect(codeOf(el)).toBe("\n@class: card");
    const cases: [string, string][] = [
      ["color: red; margin: 0", "semicolon"],
      ["width: calc(100% - 2px", "parenOrQuote"],
      ["width: 10px)", "closingParen"],
      ['content: "hola', "parenOrQuote"],
      ["grid-area: [a", "bracket"],
      ["color: red /* rojo", "comment"],
      ["background: url(a b.png)", "urlQuotes"],
      ["color: red\ncolor: blue", "duplicate"],
      ["a: b\\c", "backslash"],
      ["color: <b>", "html"],
      ["color:", "missingValue"],
      [".x { color: red", "openingBrace"],
    ];
    for (const [text, error] of cases) expect(parseCode(text), text).toMatchObject({ error });
    expect(parseCode("@src: a.js", "script")).toMatchObject({ error: "scriptSrc" });
    expect(parseCode('background: url("a b.png") /* foto */')).toEqual({ css: 'background: url("a b.png")', attrs: {} });
  });

  it("lays out column guides between the margins, with their gutters", () => {
    const bands = guideBands({ kind: "columns", count: 12, gutter: 24, margin: 80, align: "stretch" }, 1440);
    expect(bands).toHaveLength(12);
    expect(bands[0].at).toBe(80);
    expect(bands[11].at + bands[11].size).toBeCloseTo(1360, 5);
  });

  it("reads colors and finds a readable shade", () => {
    expect(parseColor("rgba(255, 0, 0, 0.1)")).toEqual({ hex: "#ff0000", alpha: 0.1 });
    expect(parseColor("#abc")).toEqual({ hex: "#aabbcc", alpha: 1 });
    expect(contrast("#000", "#fff")).toBeCloseTo(21, 0);
    expect(contrast(readableShade("#ffff00", "#ffffff"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("comment pins", () => {
  it("stay on their artboard when it moves", async () => {
    const { addComment, commentPoint, patchItems } = await import("@/lib/artifacts/design/ops");
    const doc = defaultDesign("D");
    const page = doc.pages[0];
    const board = page.items[0];
    const made = addComment(doc, { pageId: page.id, boardId: board.id, x: board.x + 40, y: board.y + 60, label: "x", text: "Más grande", author: "user" })!;
    const c = made.doc.comments[0];
    expect(commentPoint(made.doc, c)).toEqual({ x: board.x + 40, y: board.y + 60 });
    const moved = patchItems(made.doc, page.id, [board.id], (i) => ({ ...i, x: i.x + 500, y: i.y + 30 }));
    expect(commentPoint(moved, c)).toEqual({ x: board.x + 540, y: board.y + 90 });
  });

  it("move when dragged, sticking to what they land on; areas stay", async () => {
    const { addComment, commentPoint, moveComment } = await import("@/lib/artifacts/design/ops");
    const doc = defaultDesign("D");
    const page = doc.pages[0];
    const board = page.items[0];
    const made = addComment(doc, { pageId: page.id, boardId: board.id, x: board.x + 40, y: board.y + 60, label: "x", text: "Aquí", author: "user" })!;
    const off = moveComment(made.doc, made.id, { x: -500, y: -500, label: "Page 1", anchor: "canvas" });
    const c = off.comments[0];
    expect(c.boardId).toBeUndefined();
    expect(c.rel).toBeUndefined();
    expect(commentPoint(off, c)).toEqual({ x: -500, y: -500 });
    const back = moveComment(off, made.id, { x: board.x + 10, y: board.y + 10, boardId: board.id, label: "D", anchor: "artboard" });
    expect(back.comments[0]).toMatchObject({ boardId: board.id, rel: { x: 10, y: 10 }, anchor: "artboard" });
    const area = addComment(doc, { pageId: page.id, x: 0, y: 0, area: { x0: 0, y0: 0, x1: 1, y1: 1 }, label: "a", text: "Zona", author: "user" })!;
    expect(moveComment(area.doc, area.id, { x: 9, y: 9 })).toBe(area.doc);
  });
});
