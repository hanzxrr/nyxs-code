import { cancelStep } from "@/lib/artifacts/design/designStore";
import { snapPoint } from "@/lib/artifacts/design/geometry";
import { groupOf } from "@/lib/artifacts/design/ops";
import { NOTHING } from "../commands";
import type { DesignScope } from "./scope";

// Pointer on the canvas: the tools, the selection, moving, resizing and panning.
export function canvasPointerDown(e: React.PointerEvent<HTMLDivElement>, env: Pick<DesignScope, "glideRaf" | "fingers" | "gestureRef" | "vpRef" | "startGesture" | "view" | "setGhost" | "toCanvasPt" | "tool" | "itemAt" | "vector" | "pressStroke" | "setVector" | "rootRef" | "setMenu" | "editingNote" | "setEditingNote" | "space" | "setDraft" | "boardAt" | "playing" | "flash" | "t" | "snapTargets" | "items" | "sel" | "setSel">) {
  const {
    glideRaf, fingers, gestureRef, vpRef, startGesture, view, setGhost, toCanvasPt, tool, itemAt, vector, pressStroke, setVector, rootRef, setMenu,
    editingNote, setEditingNote, space, setDraft, boardAt, playing, flash, t, snapTargets, items, sel, setSel,
  } = env;
  // Menus opened from the canvas (portals) bubble here through React; they aren't the canvas.
  if (!e.currentTarget.contains(e.target as Node)) return;
  cancelAnimationFrame(glideRaf.current);
  if (e.pointerType === "touch") {
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger turns whatever the first began into a pinch.
    if (fingers.current.size === 2) {
      const g = gestureRef.current;
      if (g && (g.kind === "move" || g.kind === "resize" || g.kind === "rotate") && g.started) cancelStep();
      const [a, b] = [...fingers.current.values()];
      const r = vpRef.current?.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      startGesture({ kind: "pinch", view, mid: { x: (a.x + b.x) / 2 - (r?.left ?? 0), y: (a.y + b.y) / 2 - (r?.top ?? 0) }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) });
      setGhost({});
      return;
    }
    if (fingers.current.size > 2) return;
    // One finger on the empty canvas (or with the pencil, which a finger doesn't draw with)
    // moves the canvas; a tap there clears the selection.
    const at = toCanvasPt(e.clientX, e.clientY);
    if (tool === "pencil" || (tool === "select" && !itemAt(at.x, at.y))) {
      e.currentTarget.setPointerCapture(e.pointerId);
      startGesture({ kind: "pan", sx: e.clientX, sy: e.clientY, view, moved: false, tap: tool === "select" });
      return;
    }
  }
  // A press on the stroke adds a point; anywhere else ends its vector mode.
  if (vector && e.button === 0 && pressStroke(e)) return;
  if (vector) setVector(null);
  if (e.button === 2 && tool !== "comment") {
    startGesture({ kind: "pan", sx: e.clientX, sy: e.clientY, view, moved: false, menu: { x: e.clientX, y: e.clientY } });
    e.currentTarget.setPointerCapture(e.pointerId);
    return;
  }
  rootRef.current?.focus({ preventScroll: true });
  setMenu(null);
  if (editingNote) setEditingNote(null);
  const p = toCanvasPt(e.clientX, e.clientY);
  if (e.button === 1 || tool === "hand" || space) {
    startGesture({ kind: "pan", sx: e.clientX, sy: e.clientY, view, moved: false });
    e.currentTarget.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  if (tool === "comment") {
    startGesture({ kind: "comment", x0: p.x, y0: p.y, sx: e.clientX, sy: e.clientY });
    setDraft(null);
    return;
  }
  if (tool === "pencil") {
    const b = boardAt(p.x, p.y) ?? null;
    if (b && playing.includes(b.id)) return flash(t.nothingAddedPlaying.replace("{edit}", t.edit));
    startGesture({ kind: "pen", pts: [[p.x, p.y]], board: b && !b.locked ? b : null, last: [e.clientX, e.clientY], minSq: 4 });
    return;
  }
  if (tool !== "select") {
    const b = tool === "artboard" || tool === "note" ? null : (boardAt(p.x, p.y) ?? null);
    // A locked artboard takes nothing, and says why.
    if (b?.locked) return flash(t.lockedUnlockFirst);
    // A playing artboard is the page's own while it plays: nothing goes in.
    if (b && playing.includes(b.id)) return flash(t.nothingAddedPlaying.replace("{edit}", t.edit));
    // The start snaps as the end does (Ctrl or Cmd turns it off).
    const start = e.ctrlKey || e.metaKey ? p : snapPoint(p.x, p.y, snapTargets(new Set()), 8 / view.zoom);
    startGesture({ kind: "create", x0: start.x, y0: start.y, sx: e.clientX, sy: e.clientY, board: b });
    return;
  }
  const hit = itemAt(p.x, p.y);
  if (hit) {
    const ids = groupOf(items, hit.id);
    let next = sel.items;
    if (e.shiftKey) next = ids.every((i) => sel.items.includes(i)) ? sel.items.filter((i) => !ids.includes(i)) : [...sel.items, ...ids];
    else if (!ids.every((i) => sel.items.includes(i))) next = ids;
    setSel({ items: next, el: null });
    if (e.shiftKey) return;
    startGesture({ kind: "move", ids: next, sx: e.clientX, sy: e.clientY, started: false, alt: e.altKey, orig: new Map() });
    return;
  }
  startGesture({ kind: "marquee", x0: p.x, y0: p.y, base: e.shiftKey ? sel.items : [], prev: sel.items, started: false, sx: e.clientX, sy: e.clientY });
  if (!e.shiftKey) setSel(NOTHING);
}
