// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignEditor } from "@/components/artifacts/design/DesignEditor";
import { resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { designSnapshot, editDesign, resetDesignForTests } from "@/lib/artifacts/design/designStore";
import { mapItems } from "@/lib/artifacts/design/ops";
import { pointInTurned, resizedTurned, turnedBounds, turnPoint } from "@/lib/artifacts/design/geometry";
import { cornerOf, fromPiece, moveInPiece, toPiece } from "@/lib/artifacts/design/pieceSpace";
import { parsePath } from "@/lib/artifacts/design/vector";
import type { NoteItem, ShapeItem } from "@/lib/artifacts/design/model";

// Each opens the whole editor: slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const blank = '<!doctype html><html data-nyxs-blank="design"><body><main><p>Empty</p></main></body></html>';

/** jsdom has no PointerEvent, and its stand-in drops the coordinates. */
class PointerEventWithPlace extends MouseEvent {
  pointerId: number;
  pointerType = "mouse";
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
  }
}

const shape = (over: Partial<ShapeItem>) => ({ kind: "shape", id: "s1", shape: "rect", x: 100, y: 100, w: 200, h: 40, color: "default", ...over }) as ShapeItem;
const first = () => designSnapshot().doc!.pages[0].items[0] as ShapeItem;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));

/** How much each element from the canvas down to the piece turns it, added up. */
function turnsDrawn(canvas: HTMLElement, piece: Element): number {
  let deg = 0;
  for (let el: Element | null = piece; el && el !== canvas; el = el.parentElement) deg += Number(/rotate\(([-\d.]+)deg\)/.exec((el as HTMLElement).style.transform)?.[1] ?? 0);
  return deg;
}

async function open(item: ShapeItem | NoteItem) {
  resetArtifactsForTests([{ id: "d1", name: "Landing", type: "design", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 }], [], { d1: [blank] });
  const view = render(<DesignEditor artifactId="d1" />);
  await settle();
  await act(async () => editDesign((d) => mapItems(d, d.pages[0].id, () => [item])));
  await settle();
  const canvas = view.container.querySelector<HTMLElement>(".touch-none.select-none")!;
  const world = canvas.firstElementChild as HTMLElement;
  const [, x, y, zoom] = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(world.style.transform)!.map(Number);
  /** A canvas point, as the pointer gives it. */
  const at = (p: { x: number; y: number }, more: object = {}) => ({ clientX: p.x * zoom + x, clientY: p.y * zoom + y, pointerId: 1, button: 0, buttons: 1, ...more });
  return { canvas, world, at, ...view };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("PointerEvent", PointerEventWithPlace);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  HTMLElement.prototype.setPointerCapture = () => {};
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  localStorage.clear();
  sessionStorage.clear();
  resetDesignForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a turned piece of the canvas", () => {
  it.each([
    ["rect", {}],
    ["oval", {}],
    ["pen", { d: "M0 0 L200 40" }],
    ["image", { src: "assets/a.png" }],
    ["video", { src: "assets/a.mp4" }],
    ["rect", { flipX: true }],
    ["image", { src: "assets/a.png", flipX: true, flipY: true }],
  ] as [ShapeItem["shape"], Partial<ShapeItem>][])("draws a %s (%o) at its angle, once", async (kind, over) => {
    const { world } = await open(shape({ shape: kind, rotate: 45, ...over }));
    const box = world.firstElementChild!;
    expect(turnsDrawn(world, box.firstElementChild!)).toBe(45);
    // The flip is the piece's own, inside its turned box.
    const own = (box.firstElementChild as HTMLElement).style.transform;
    expect(own.includes("scaleX(-1)")).toBe(!!over.flipX);
    expect(own.includes("scaleY(-1)")).toBe(!!over.flipY);
  });

  it("draws a text at its angle, once", async () => {
    const { world } = await open({ kind: "note", id: "n1", style: "title1", x: 0, y: 0, w: 240, h: 40, text: "Hi", size: 24, rotate: 30 } as NoteItem);
    expect(turnsDrawn(world, world.firstElementChild!.firstElementChild!)).toBe(30);
  });

  it("is picked where it's drawn, not where it would be straight", async () => {
    // 200×40 around (200, 120), on end: it covers x 180–220, y 20–220.
    const { canvas, at, container } = await open(shape({ rotate: 90 }));
    const picked = () => container.querySelectorAll(".pointer-events-auto.absolute").length > 0;
    fireEvent.pointerDown(canvas, at({ x: 120, y: 120 }));
    fireEvent.pointerUp(canvas, at({ x: 120, y: 120 }, { buttons: 0 }));
    await settle();
    expect(picked()).toBe(false);
    fireEvent.pointerDown(canvas, at({ x: 200, y: 40 }));
    fireEvent.pointerUp(canvas, at({ x: 200, y: 40 }, { buttons: 0 }));
    await settle();
    expect(picked()).toBe(true);
  });

  it("follows the handle being dragged, with the far side still", async () => {
    const { canvas, at, container } = await open(shape({ rotate: 90 }));
    fireEvent.pointerDown(canvas, at({ x: 200, y: 120 }));
    fireEvent.pointerUp(canvas, at({ x: 200, y: 120 }, { buttons: 0 }));
    await settle();
    // The right side's handle is drawn at the bottom, (200, 220).
    const right = [...container.querySelectorAll<HTMLElement>(".pointer-events-auto.absolute")].find((el) => el.style.width === "8px" && el.style.left !== "-4px")!;
    fireEvent.pointerDown(right, at({ x: 200, y: 220 }));
    fireEvent.pointerMove(canvas, at({ x: 200, y: 260 }));
    fireEvent.pointerMove(canvas, at({ x: 200, y: 320 }));
    fireEvent.pointerUp(canvas, at({ x: 200, y: 320 }, { buttons: 0 }));
    await settle();
    const s = first();
    expect(s.w).toBeCloseTo(300, 4);
    expect(s.h).toBeCloseTo(40, 4);
    expect(s.rotate).toBe(90);
    // Drawn from y 20 to y 320: its left side, at the top, hasn't moved.
    const left = turnPoint(s.x, s.y + s.h / 2, s.x + s.w / 2, s.y + s.h / 2, 90);
    expect(left.x).toBeCloseTo(200, 4);
    expect(left.y).toBeCloseTo(20, 4);
  });
});

describe("the bar over a turned piece", () => {
  /** The bar's top edge and height on screen; its height is the one it's laid out with. */
  const bar = (container: HTMLElement) => parseFloat(container.querySelector<HTMLElement>("[data-mega-selection-strip]")!.style.top) + 40;

  it("sits above it as drawn, not over it", async () => {
    // 300×40 on end around (250, 400): drawn from y 250 to y 550.
    const { canvas, at, container } = await open(shape({ x: 100, y: 380, w: 300, rotate: 90 }));
    fireEvent.pointerDown(canvas, at({ x: 250, y: 400 }));
    fireEvent.pointerUp(canvas, at({ x: 250, y: 400 }, { buttons: 0 }));
    await settle();
    expect(bar(container)).toBeLessThanOrEqual(at({ x: 250, y: 250 }).clientY);
  });

  it("leaves a stroke's points and handles clear while they're edited", async () => {
    // Its middle handles reach above and below the stroke itself.
    const { canvas, at, container } = await open(shape({ shape: "pen", x: 100, y: 380, w: 240, h: 90, d: "M0 60 C40 -120 80 260 120 60 C160 -160 200 40 240 0", rotate: -35 }));
    const p = fromPiece({ x: 0, y: 60 }, first());
    fireEvent.pointerDown(canvas, at(p));
    fireEvent.pointerUp(canvas, at(p, { buttons: 0 }));
    fireEvent.doubleClick(canvas, at(p));
    await settle();
    const dots = [...container.querySelectorAll<HTMLElement>(".pointer-events-auto.absolute.cursor-move")];
    expect(dots.length).toBeGreaterThan(3);
    const tops = parsePath(first().d!)!.flatMap((a) => [a, a.in, a.out].filter((q) => !!q)).map((q) => at(fromPiece(q, first())).clientY);
    expect(bar(container)).toBeLessThanOrEqual(Math.min(...tops));
  });

  it("takes the upright box of a turned one", () => {
    const b = turnedBounds({ x: 100, y: 100, w: 200, h: 40 }, 90);
    expect([b.x, b.y, b.w, b.h].map((n) => Math.round(n))).toEqual([180, 20, 40, 200]);
    const straight = { x: 1, y: 2, w: 3, h: 4 };
    expect(turnedBounds(straight)).toBe(straight);
  });
});

describe("the points of a turned or flipped stroke", () => {
  const stroke = (over: Partial<ShapeItem>) => shape({ shape: "pen", x: 100, y: 100, w: 200, h: 60, d: "M0 0 L100 60 L200 0", ...over });
  /** Where the page draws each point of the stroke: its path through the flips of its svg and the
   *  turn of its box, as their styles say. */
  const drawn = () => {
    const box = document.querySelector<HTMLElement>(".touch-none.select-none")!.firstElementChild!.firstElementChild as HTMLElement;
    const svg = box.firstElementChild as SVGElement;
    const [x, y, w, h] = [box.style.left, box.style.top, box.style.width, box.style.height].map(parseFloat);
    const turn = Number(/rotate\(([-\d.]+)deg\)/.exec(box.style.transform)?.[1] ?? 0);
    const flipped = (axis: string) => svg.style.transform.includes(`scale${axis}(-1)`);
    return parsePath(svg.querySelector("path")!.getAttribute("d")!)!.map((a) => turnPoint(x + (flipped("X") ? w - a.x : a.x), y + (flipped("Y") ? h - a.y : a.y), x + w / 2, y + h / 2, turn));
  };
  const placed = [
    ["straight", {}],
    ["turned", { rotate: 90 }],
    ["turned at an angle", { rotate: -37 }],
    ["flipped", { flipX: true }],
    ["turned and flipped", { rotate: 50, flipX: true }],
    ["turned and flipped both ways", { rotate: 120, flipX: true, flipY: true }],
  ] as [string, Partial<ShapeItem>][];

  async function edit(over: Partial<ShapeItem>) {
    const o = await open(stroke(over));
    const corner = drawn()[1];
    fireEvent.doubleClick(o.canvas, o.at(corner));
    await settle();
    const points = () => [...o.container.querySelectorAll<HTMLElement>(".pointer-events-auto.absolute.cursor-move")].filter((el) => el.getAttribute("aria-label")?.match(/^Point/));
    const root = o.container.querySelector<HTMLElement>("[data-design-editor]")!;
    return { ...o, points, root };
  }
  const near = (a: { x: number; y: number }, b: { x: number; y: number }, what = "") => {
    // A stroke's points are saved to a tenth of a pixel.
    expect(Math.abs(a.x - b.x), `${what} x`).toBeLessThan(0.1);
    expect(Math.abs(a.y - b.y), `${what} y`).toBeLessThan(0.1);
  };

  it.each(placed)("are shown on the stroke: %s", async (_name, over) => {
    const { points, at } = await edit(over);
    expect(points()).toHaveLength(3);
    for (const [n, p] of drawn().entries()) {
      const s = at(p);
      near({ x: parseFloat(points()[n].style.left), y: parseFloat(points()[n].style.top) }, { x: s.clientX, y: s.clientY }, `point ${n}`);
    }
  });

  it.each(placed)("follow the pointer, the others still: %s", async (_name, over) => {
    const { points, at, canvas } = await edit(over);
    const before = drawn();
    fireEvent.pointerDown(points()[2], at(before[2]));
    // Past the old box, so it grows and its middle moves, in two steps.
    fireEvent.pointerMove(canvas, at({ x: before[2].x + 20, y: before[2].y - 10 }));
    fireEvent.pointerMove(canvas, at({ x: before[2].x + 60, y: before[2].y - 45 }));
    fireEvent.pointerUp(canvas, at({ x: before[2].x + 60, y: before[2].y - 45 }, { buttons: 0 }));
    await settle();
    const after = drawn();
    near(after[0], before[0], "first");
    near(after[1], before[1], "second");
    near(after[2], { x: before[2].x + 60, y: before[2].y - 45 }, "dragged");
  });

  it.each(placed)("are added where the stroke is pressed: %s", async (_name, over) => {
    const { at, canvas } = await edit(over);
    const before = drawn();
    const mid = { x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2 };
    fireEvent.pointerDown(canvas, at(mid));
    fireEvent.pointerUp(canvas, at(mid, { buttons: 0 }));
    await settle();
    const after = drawn();
    expect(after).toHaveLength(4);
    near(after[1], mid, "added");
    for (const [a, b] of [[0, 0], [2, 1], [3, 2]]) near(after[a], before[b], `kept ${b}`);
  });

  it.each(placed)("are removed with the rest still, and moved by the arrows as seen: %s", async (_name, over) => {
    const { points, at, canvas, root } = await edit(over);
    const before = drawn();
    const press = async (n: number) => {
      const p = drawn()[n];
      fireEvent.pointerDown(points()[n], at(p));
      fireEvent.pointerUp(canvas, at(p, { buttons: 0 }));
      await settle();
    };
    await press(2);
    fireEvent.keyDown(root, { key: "ArrowRight", shiftKey: true });
    await settle();
    near(drawn()[2], { x: before[2].x + 10, y: before[2].y }, "arrow");
    near(drawn()[0], before[0], "first");
    await press(1);
    fireEvent.keyDown(root, { key: "Delete" });
    await settle();
    const left = drawn();
    expect(left).toHaveLength(2);
    near(left[0], before[0], "first");
    near(left[1], { x: before[2].x + 10, y: before[2].y }, "last");
  });

  it("goes back and forth between the canvas and the piece", () => {
    for (const [, over] of placed) {
      const p = stroke(over);
      const q = { x: 31, y: 12 };
      near(toPiece(fromPiece(q, p), p), q);
      const by = moveInPiece(7, -4, p);
      const a = fromPiece(q, p);
      near(fromPiece({ x: q.x + by.x, y: q.y + by.y }, p), { x: a.x + 7, y: a.y - 4 });
      const box = { x: -15, y: 8, w: 90, h: 33 };
      near(fromPiece({ x: q.x - box.x, y: q.y - box.y }, { ...p, ...box, ...cornerOf(box, p) }), a);
    }
  });
});

describe("the geometry of a turned box", () => {
  const box = { x: 100, y: 100, w: 200, h: 40 };
  it("turns clockwise, as CSS does, and back", () => {
    const p = turnPoint(300, 120, 200, 120, 90);
    expect([p.x, p.y].map((n) => Math.round(n))).toEqual([200, 220]);
    const back = pointInTurned(p.x, p.y, box, 90);
    expect([back.x, back.y].map((n) => Math.round(n))).toEqual([300, 120]);
  });
  it("keeps the corner opposite to the one dragged, at any angle", () => {
    for (const deg of [-170, -33, 12, 45, 90, 135]) {
      const next = resizedTurned(box, { x: 100, y: 100, w: 260, h: 90 }, deg);
      const before = turnPoint(box.x, box.y, 200, 120, deg);
      const after = turnPoint(next.x, next.y, next.x + next.w / 2, next.y + next.h / 2, deg);
      expect(after.x, String(deg)).toBeCloseTo(before.x, 6);
      expect(after.y, String(deg)).toBeCloseTo(before.y, 6);
    }
  });
});
