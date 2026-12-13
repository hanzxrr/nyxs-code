import { ask } from "@/lib/artifacts/design/boardBridge";
import { copyBoardPage, editDesign } from "@/lib/artifacts/design/designStore";
import { snap45 } from "@/lib/artifacts/design/geometry";
import { MAIN_BOARD_ID, newId, type CanvasItem } from "@/lib/artifacts/design/model";
import { mapItems } from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import { NOTHING } from "../commands";
import type { Gesture } from "./types";
import type { DesignScope } from "./scope";

export function canvasPointerUp(e: React.PointerEvent<HTMLDivElement>, env: Pick<DesignScope, "fingers" | "gestureRef" | "setBusy" | "setGhost" | "toCanvasPt" | "pendingMenu" | "setSel" | "place" | "ghostEnd" | "finishPen" | "page" | "dropCopies" | "startComment" | "boards">) {
  const { fingers, gestureRef, setBusy, setGhost, toCanvasPt, pendingMenu, setSel, place, ghostEnd, finishPen, page, dropCopies, startComment, boards } = env;
  fingers.current.delete(e.pointerId);
  const g = gestureRef.current;
  // A pinch lasts while two fingers are down; the one left doesn't start anything.
  if (g?.kind === "pinch" && fingers.current.size > 0) return;
  gestureRef.current = null;
  setBusy(null);
  setGhost({});
  if (!g) return;
  const p = toCanvasPt(e.clientX, e.clientY);
  // The right button: a drag scrolled the canvas; a click opens the menu (on the contextmenu event that follows).
  if (g.kind === "pan" && g.menu) pendingMenu.current = g.moved ? null : { x: e.clientX, y: e.clientY };
  if (g.kind === "pan" && g.tap && !g.moved) setSel(NOTHING);
  if (g.kind === "create") void place(g, ghostEnd(g, p, e.shiftKey).x, ghostEnd(g, p, e.shiftKey).y, e.shiftKey);
  if (g.kind === "pen") void finishPen(g);
  // Alt held as the pointer is let go makes the drop a copy.
  if (g.kind === "move" && g.started && e.altKey && page) dropCopies(g);
  if (g.kind === "comment") void startComment(g.x0, g.y0, p.x, p.y, e.clientX, e.clientY);
  if (g.kind === "marquee" && g.inside) {
    const b = boards.find((x) => x.id === g.inside?.board);
    if (b) {
      const r = g.inside.box;
      const f = (v: number, o: number, d: number) => Math.max(0, Math.min(1, (v - o) / d));
      void ask(frameFor(b.id), "selectIn", { x0: f(r.x, b.x, b.w), y0: f(r.y, b.y, b.h), x1: f(r.x + r.w, b.x, b.w), y1: f(r.y + r.h, b.y, b.h) });
    }
  }
}

// An Alt-drop: the pieces stay where they were dropped and copies of them go back where they
// started, in the same undo step as the move.
export function dropMovedCopies(g: Extract<Gesture, { kind: "move" }>, env: Pick<DesignScope, "page" | "items" | "roomFor" | "flash" | "t">) {
  const { page, items, roomFor, flash, t } = env;
  if (!page) return;
  const from = items.filter((i) => g.ids.includes(i.id));
  if (!roomFor(from.filter((i) => i.kind !== "artboard").length)) return;
  const copies = from.map((i) => {
    const at = g.orig.get(i.id) ?? { x: i.x, y: i.y };
    return { ...structuredClone(i), ...at, id: i.kind === "artboard" ? newId("board") : newId(i.kind), ...(i.kind === "artboard" ? { source: "board" as const } : {}) } as CanvasItem;
  });
  copies.forEach((c, n) => {
    const src = from[n];
    if (c.kind === "artboard" && src.kind === "artboard") void copyBoardPage(src.source === "main" ? MAIN_BOARD_ID : src.id, c.id);
  });
  editDesign((d) => mapItems(d, page.id, (list) => [...list, ...copies]), { merge: true });
  flash(t.copied);
}

export function shapeEnd(g: Extract<Gesture, { kind: "create" }>, p: { x: number; y: number }, shift: boolean, env: Pick<DesignScope, "tool" | "shape">) {
  const { tool, shape } = env;
  if (tool === "shape" && (shape === "line" || shape === "arrow") && shift) {
    const [x, y] = snap45(g.x0, g.y0, p.x, p.y);
    return { x, y };
  }
  return p;
}
