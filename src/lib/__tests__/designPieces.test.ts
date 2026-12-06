// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { piecePage, pieceTitle } from "@/lib/artifacts/design/pieces";
import type { CanvasItem } from "@/lib/artifacts/design/model";

describe("loose pieces dragged out of an artboard", () => {
  it("keep the artboard's head and sit alone on a clear ground", () => {
    const html = piecePage('<html><head><link href="fonts.css" rel="stylesheet"><style>.card{color:red}</style></head><body><main><div class="card">Hi</div></main></body></html>', '<div class="card">Hi</div>');
    expect(html).toContain('<link href="fonts.css" rel="stylesheet">');
    expect(html).toContain(".card{color:red}");
    expect(html).toContain('<body><div class="card">Hi</div></body>');
    expect(html).toContain("background:transparent!important");
    expect(html).not.toContain("<main>");
  });

  it("are named after their kind, with a number when it's taken", () => {
    const boards = (titles: string[]) => titles.map((title, i) => ({ kind: "artboard", id: `b${i}`, title, x: 0, y: 0, w: 1, h: 1 })) as unknown as CanvasItem[];
    expect(pieceTitle("div", [])).toBe("Div");
    expect(pieceTitle("div", boards(["Div", "Div 2"]))).toBe("Div 3");
    expect(pieceTitle("", [])).toBe("Piece");
  });
});

describe("an artboard's radius per corner", () => {
  it("is drawn per corner and survives Copy and Paste properties", async () => {
    const { radiusCss, radiusCorners } = await import("@/lib/artifacts/design/model");
    const { applyStyle, styleOf } = await import("@/lib/artifacts/design/ops");
    expect(radiusCss(12)).toBe("12px");
    expect(radiusCss([8, 8, 0, 0])).toBe("8px 8px 0px 0px");
    expect(radiusCorners(6)).toEqual([6, 6, 6, 6]);
    const board = { kind: "artboard", id: "a", title: "A", x: 0, y: 0, w: 10, h: 10, source: "board", radius: [8, 8, 0, 0] } as const;
    const other = { ...board, id: "b", radius: 0 };
    const doc = { version: 1, pages: [{ id: "p", name: "P", items: [board, other] }], comments: [] };
    const out = applyStyle(doc as never, "p", ["b"], styleOf(board as never)!);
    expect((out.pages[0].items[1] as { radius: unknown }).radius).toEqual([8, 8, 0, 0]);
  });
});

describe("a copy of canvas pieces", () => {
  it("is never locked, sits on whole pixels and keeps whether an artboard was hand-made", async () => {
    const { cloneItems } = await import("@/lib/artifacts/design/ops");
    const [note, board] = cloneItems(
      [
        { kind: "note", id: "n", x: 1.4, y: 2.6, w: 10, h: 10, locked: true } as never,
        { kind: "artboard", id: "a", title: "A", x: 0, y: 0, w: 10, h: 10, source: "main" } as never,
      ],
      16.2,
      16.2,
    ) as unknown as { x: number; y: number; locked?: boolean; handmade?: boolean; source?: string }[];
    expect(note).toMatchObject({ x: 18, y: 19 });
    expect(note.locked).toBeUndefined();
    expect(board.handmade).toBeUndefined();
    expect(board.source).toBe("board");
  });
});

describe("the canvas's limit of loose pieces", () => {
  it("lets up to 200 in and says how many to delete past it", async () => {
    const { piecesRoom, piecesLimitText, MAX_PIECES } = await import("@/lib/artifacts/design/ops");
    const { getTranslations } = await import("@/lib/i18n");
    const t = getTranslations("en-US").design as unknown as Record<string, string>;
    const doc = (n: number) => ({ version: 1, pages: [{ id: "p", name: "P", items: Array.from({ length: n }, (_, i) => ({ kind: "note", id: `n${i}` })).concat([{ kind: "artboard", id: "a" }] as never) }], comments: [] }) as never;
    expect(piecesRoom(doc(199), 1)).toBeNull();
    expect(piecesLimitText(piecesRoom(doc(MAX_PIECES), 1)!, t)).toBe("This canvas is at its limit of 200 notes, shapes, drawings and pictures. Delete some to add more.");
    expect(piecesLimitText(piecesRoom(doc(198), 5)!, t)).toBe("This canvas holds 198 notes, shapes, drawings and pictures. Its limit is 200. Delete 3 first.");
  });
});

describe("a rectangle's radius", () => {
  it("is the last one set on a rectangle of the design, and nothing is kept for the default", async () => {
    const { rectCss, rectRadius, rememberRectRadius } = await import("@/lib/artifacts/design/rectRadius");
    const rect = { kind: "shape", id: "r", shape: "rect", x: 0, y: 0, w: 120, h: 120, color: "default" } as never;
    const oval = { ...(rect as object), shape: "oval" } as never;
    localStorage.clear();
    expect(rectCss("d1")).toBeUndefined();
    rememberRectRadius("d1", rect, { css: { "border-radius": "20px" } } as never);
    expect(rectRadius("d1")).toBe(20);
    expect(rectCss("d1")).toEqual({ "border-radius": "20px" });
    expect(rectRadius("d2")).toBe(8);
    rememberRectRadius("d1", oval, { css: { "border-radius": "4px" } } as never);
    expect(rectRadius("d1")).toBe(20);
    rememberRectRadius("d1", rect, { css: { "border-radius": "8px" } } as never);
    expect(localStorage.getItem("design-rect-radius/d1")).toBeNull();
  });
});
