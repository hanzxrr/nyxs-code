// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignEditor } from "@/components/artifacts/design/DesignEditor";
import { resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { designSnapshot, editDesign, resetDesignForTests } from "@/lib/artifacts/design/designStore";
import { mapItems } from "@/lib/artifacts/design/ops";
import { pointInTurned, resizedTurned, turnPoint } from "@/lib/artifacts/design/geometry";
import type { NoteItem, ShapeItem } from "@/lib/artifacts/design/model";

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
