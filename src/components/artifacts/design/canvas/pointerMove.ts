import { ask, type Rect } from "@/lib/artifacts/design/boardBridge";
import { editDesign } from "@/lib/artifacts/design/designStore";
import { boxFrom, contains, fitStroke, intersects, scalePath, snap45, snapBox, snapPoint, type SnapGuide, pointInTurned, resizedTurned } from "@/lib/artifacts/design/geometry";
import { boundsOf, type CanvasItem, type ShapeItem } from "@/lib/artifacts/design/model";
import { groupOf, patchItems } from "@/lib/artifacts/design/ops";
import { clampZoom } from "@/lib/artifacts/design/viewport";
import { frameFor } from "@/lib/artifacts/design/frames";
import { moveAnchor, moveHandle, moveHandleAlone, nearestOnPath, pullHandles } from "@/lib/artifacts/design/vector";
import type { Inset } from "./types";
import { DRAG_PX } from "./settings";
import { fromPiece, moveInPiece, toPiece } from "@/lib/artifacts/design/pieceSpace";
import type { DesignScope } from "./scope";

export function canvasPointerMove(e: React.PointerEvent<HTMLDivElement>, env: Pick<DesignScope, "fingers" | "gestureRef" | "vectorAnchors" | "vectorItem" | "toCanvasPt" | "view" | "setStrokeHover" | "tool" | "space" | "setHoverItem" | "itemAt" | "setGhost" | "ghost" | "commentHoverBusy" | "boardAt" | "setHover" | "vpRef" | "setView" | "items" | "live" | "setSelState" | "boards" | "snapTargets" | "effectivePage" | "shape" | "crop" | "setCrop" | "writeVector">) {
  const {
    fingers, gestureRef, vectorAnchors, vectorItem, toCanvasPt, view, setStrokeHover, tool, space, setHoverItem, itemAt, setGhost, ghost,
    commentHoverBusy, boardAt, setHover, vpRef, setView, items, live, setSelState, boards, snapTargets, effectivePage, shape, crop, setCrop,
    writeVector,
  } = env;
  if (e.pointerType === "touch" && fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const g = gestureRef.current;
  if (!g && vectorAnchors && vectorItem) {
    const q = toCanvasPt(e.clientX, e.clientY);
    const hit = nearestOnPath(vectorAnchors, toPiece(q, vectorItem), 6 / view.zoom);
    setStrokeHover(hit ? fromPiece(hit.at, vectorItem) : null);
  }
  if (!g) {
    if (tool === "select" && !space) {
      const p = toCanvasPt(e.clientX, e.clientY);
      setHoverItem(itemAt(p.x, p.y)?.id ?? null);
    }
    // The Note tool shows where the note would land, before the click.
    if (tool === "note" && !space) {
      const p = toCanvasPt(e.clientX, e.clientY);
      setGhost({ note: { x: Math.round(p.x), y: Math.round(p.y) } });
    } else if (ghost.note) setGhost({});
    if (tool === "comment" && !commentHoverBusy.current) {
      const p = toCanvasPt(e.clientX, e.clientY);
      const b = boardAt(p.x, p.y);
      if (!b) setHover(null);
      else {
        commentHoverBusy.current = true;
        void ask<{ rect: Rect } | null>(frameFor(b.id), "pointAt", { x: p.x - b.x, y: p.y - b.y }).then((hit) => {
          commentHoverBusy.current = false;
          setHover(hit ? { board: b.id, rect: hit.rect } : null);
        });
      }
    }
    return;
  }
  const p = toCanvasPt(e.clientX, e.clientY);
  const snapOff = e.ctrlKey || e.metaKey;
  const thr = 8 / view.zoom;
  switch (g.kind) {
    case "pinch": {
      if (!fingers.current.has(e.pointerId)) return;
      const [a, b] = [...fingers.current.values()];
      if (!a || !b) return;
      const r = vpRef.current?.getBoundingClientRect();
      const mid = { x: (a.x + b.x) / 2 - (r?.left ?? 0), y: (a.y + b.y) / 2 - (r?.top ?? 0) };
      const zoom = clampZoom((g.view.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / g.dist);
      // The canvas point under the fingers' middle stays under it.
      const wx = (g.mid.x - g.view.x) / g.view.zoom;
      const wy = (g.mid.y - g.view.y) / g.view.zoom;
      setView({ zoom, x: mid.x - wx * zoom, y: mid.y - wy * zoom });
      return;
    }
    case "pan": {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      // A tap tolerates a finger's wobble (9 px).
      if (!g.moved && Math.hypot(dx, dy) < (g.tap ? 9 : 3)) return;
      g.moved = true;
      setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy });
      return;
    }
    case "marquee": {
      if (!g.started && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_PX) return;
      g.started = true;
      const box = boxFrom(g.x0, g.y0, p.x, p.y);
      const hits = items
        .filter((i) => !i.locked && (i.kind === "artboard" ? contains(box, i) : intersects(box, live(i))))
        .flatMap((i) => groupOf(items, i.id));
      setSelState({ items: [...new Set([...g.base, ...hits])], el: null });
      setGhost({ marquee: box });
      // Nothing whole on the canvas, but part of one artboard: its elements, on release.
      const touched = boards.filter((b) => !b.locked && intersects(box, b) && !contains(box, b));
      g.inside = !hits.length && !g.base.length && touched.length === 1 ? { board: touched[0].id, box } : undefined;
      return;
    }
    case "move": {
      const dx0 = (e.clientX - g.sx) / view.zoom;
      const dy0 = (e.clientY - g.sy) / view.zoom;
      if (!g.started) {
        if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_PX) return;
        g.started = true;
        editDesign((d) => ({ ...d }));
        for (const i of items) if (g.ids.includes(i.id) && !i.locked) g.orig.set(i.id, { x: i.x, y: i.y });
      }
      // Alt, held now or pressed partway, makes the drop a copy (locked pieces only copy).
      g.alt = e.altKey;
      let dx = dx0;
      let dy = dy0;
      // Shift keeps the move straight: across, down or on a 45° diagonal.
      if (e.shiftKey) [dx, dy] = snap45(0, 0, dx, dy);
      const moving = items.filter((i) => g.orig.has(i.id));
      let guidesOut: SnapGuide[] = [];
      if (!snapOff && moving.length) {
        const b0 = boundsOf(moving.map((i) => ({ ...i, ...live(i), x: g.orig.get(i.id)!.x + dx, y: g.orig.get(i.id)!.y + dy }) as CanvasItem));
        if (b0) {
          const s = snapBox(b0, snapTargets(new Set(g.orig.keys())), thr);
          dx += s.dx;
          dy += s.dy;
          guidesOut = s.guides;
        }
      }
      editDesign((d) => patchItems(d, effectivePage, [...g.orig.keys()], (i) => ({ ...i, x: Math.round(g.orig.get(i.id)!.x + dx), y: Math.round(g.orig.get(i.id)!.y + dy) })), { merge: true });
      setGhost({ guides: guidesOut, tag: { x: e.clientX, y: e.clientY, copy: g.alt } });
      return;
    }
    case "resize": {
      if (!g.started) {
        g.started = true;
        editDesign((d) => ({ ...d }));
      }
      const b = g.box;
      let x0 = b.x;
      let y0 = b.y;
      let x1 = b.x + b.w;
      let y1 = b.y + b.h;
      let px = p.x;
      let py = p.y;
      // A turned piece is resized along its own sides, which line up with nothing to snap to.
      const turn = g.orig.length === 1 ? (g.orig[0].rotate ?? 0) : 0;
      if (turn) ({ x: px, y: py } = pointInTurned(px, py, b, turn));
      else if (!snapOff) {
        const s = snapPoint(px, py, snapTargets(new Set(g.ids)), thr);
        px = s.x;
        py = s.y;
        setGhost({ guides: s.guides });
      }
      if (g.handle.includes("w")) x0 = Math.min(px, x1 - 1);
      if (g.handle.includes("e")) x1 = Math.max(px, x0 + 1);
      if (g.handle.includes("n")) y0 = Math.min(py, y1 - 1);
      if (g.handle.includes("s")) y1 = Math.max(py, y0 + 1);
      if (e.shiftKey && g.handle.length === 2) {
        const ratio = b.w / Math.max(1, b.h);
        const w = x1 - x0;
        const h = y1 - y0;
        if (w / ratio > h) {
          if (g.handle.includes("n")) y0 = y1 - w / ratio;
          else y1 = y0 + w / ratio;
        } else if (g.handle.includes("w")) x0 = x1 - h * ratio;
        else x1 = x0 + h * ratio;
      }
      if (turn) {
        const r = resizedTurned(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, turn);
        [x0, y0, x1, y1] = [r.x, r.y, r.x + r.w, r.y + r.h];
      }
      const sx = (x1 - x0) / Math.max(1, b.w);
      const sy = (y1 - y0) / Math.max(1, b.h);
      const byId = new Map(g.orig.map((i) => [i.id, i]));
      editDesign(
        (d) =>
          patchItems(d, effectivePage, g.ids, (cur) => {
            const o = byId.get(cur.id);
            if (!o || o.locked) return cur;
            const nx = x0 + (o.x - b.x) * sx;
            const ny = y0 + (o.y - b.y) * sy;
            if (o.kind === "artboard") return { ...o, x: Math.round(nx), y: Math.round(ny), w: Math.round(Math.min(8000, Math.max(120, o.w * sx))), h: Math.round(Math.min(8000, Math.max(120, o.h * sy))) };
            if (o.kind === "note") return { ...o, x: nx, y: ny, w: Math.min(2000, Math.max(o.style === "note" ? 120 : 24, o.w * sx)) };
            if (o.shape === "line" || o.shape === "arrow") return { ...o, x: nx, y: ny, x2: (o.x2 ?? 0) * sx, y2: (o.y2 ?? 0) * sy };
            if (o.shape === "pen" && o.d) return { ...o, x: nx, y: ny, w: Math.max(2, o.w * sx), h: Math.max(2, o.h * sy), d: scalePath(o.d, sx, sy) };
            return { ...o, x: nx, y: ny, w: Math.min(8000, Math.max(2, o.w * sx)), h: Math.min(8000, Math.max(2, o.h * sy)) };
          }),
        { merge: true },
      );
      setGhost((gh) => ({ ...gh, label: { text: `${Math.round(x1 - x0)} × ${Math.round(y1 - y0)}`, x: (x0 + x1) / 2, y: y1 } }));
      return;
    }
    case "rotate": {
      const a = (Math.atan2(p.y - g.cy, p.x - g.cx) * 180) / Math.PI;
      let r = g.r0 + a - g.a0;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      else {
        r = Math.round(r);
        const near = Math.round(r / 90) * 90;
        if (Math.abs(r - near) <= 3) r = near;
      }
      r = ((((r + 180) % 360) + 360) % 360) - 180;
      editDesign((d) => patchItems(d, effectivePage, [g.id], (i) => ({ ...i, rotate: r })), { merge: g.started });
      g.started = true;
      setGhost({ label: { text: `${r}°`, x: g.cx, y: g.cy } });
      return;
    }
    case "lineEnd": {
      let px = p.x;
      let py = p.y;
      const it = items.find((i) => i.id === g.id) as ShapeItem | undefined;
      if (!it) return;
      const other = g.end === "end" ? { x: it.x, y: it.y } : { x: it.x + (it.x2 ?? 0), y: it.y + (it.y2 ?? 0) };
      if (e.shiftKey) [px, py] = snap45(other.x, other.y, px, py);
      else if (!snapOff) {
        const s = snapPoint(px, py, snapTargets(new Set([g.id])), thr);
        px = s.x;
        py = s.y;
        setGhost({ guides: s.guides });
      }
      editDesign(
        (d) => patchItems(d, effectivePage, [g.id], (i) => (g.end === "end" ? { ...i, x2: px - i.x, y2: py - i.y } : { ...i, x: px, y: py, x2: other.x - px, y2: other.y - py })),
        { merge: g.started },
      );
      g.started = true;
      return;
    }
    case "create": {
      let x1 = p.x;
      let y1 = p.y;
      let guidesOut: SnapGuide[] = [];
      if (!snapOff) {
        const s = snapPoint(x1, y1, snapTargets(new Set()), thr);
        x1 = s.x;
        y1 = s.y;
        guidesOut = s.guides;
      }
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_PX) return;
      if (tool === "shape" && (shape === "line" || shape === "arrow")) {
        if (e.shiftKey) [x1, y1] = snap45(g.x0, g.y0, x1, y1);
        setGhost({ line: { x0: g.x0, y0: g.y0, x1, y1 }, guides: guidesOut });
        return;
      }
      if (tool === "note" || tool === "text") return;
      let box = boxFrom(g.x0, g.y0, x1, y1);
      // Shift squares a shape; an artboard keeps the size drawn.
      if (e.shiftKey && tool !== "artboard") {
        const s = Math.max(box.w, box.h);
        box = { x: x1 < g.x0 ? g.x0 - s : g.x0, y: y1 < g.y0 ? g.y0 - s : g.y0, w: s, h: s };
      }
      setGhost({ box, onBoard: !!g.board, guides: guidesOut, label: { text: `${Math.round(box.w)} × ${Math.round(box.h)}`, x: box.x + box.w / 2, y: box.y + box.h } });
      return;
    }
    case "pen": {
      const [lx, ly] = g.last;
      if ((e.clientX - lx) ** 2 + (e.clientY - ly) ** 2 < g.minSq) return;
      g.last = [e.clientX, e.clientY];
      g.pts.push([p.x, p.y]);
      // Past 3000 points every other one goes, and the next must be twice as far.
      if (g.pts.length > 3000) {
        g.pts = g.pts.filter((_, i) => i % 2 === 0);
        g.minSq *= 4;
      }
      // The stroke shows smoothed as it's drawn, as it will be kept.
      setGhost({ pen: g.pts.length > 1 ? fitStroke(g.pts, 1.25 / view.zoom) : `M${g.pts[0][0]} ${g.pts[0][1]}` });
      return;
    }
    case "comment": {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_PX) return;
      setGhost({ comment: boxFrom(g.x0, g.y0, p.x, p.y), commentFrom: { x: g.x0, y: g.y0 } });
      return;
    }
    case "crop": {
      if (!crop) return;
      const dx = (e.clientX - g.sx) / view.zoom;
      const dy = (e.clientY - g.sy) / view.zoom;
      const [t0, r0, b0, l0] = g.inset;
      const w = crop.rect.w;
      const h = crop.rect.h;
      const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
      let next: Inset = [t0, r0, b0, l0];
      if (g.handle.includes("n")) next[0] = clamp(t0 + dy, h - b0 - 8);
      if (g.handle.includes("s")) next[2] = clamp(b0 - dy, h - t0 - 8);
      if (g.handle.includes("w")) next[3] = clamp(l0 + dx, w - r0 - 8);
      if (g.handle.includes("e")) next[1] = clamp(r0 - dx, w - l0 - 8);
      next = next.map((v) => Math.round(v)) as Inset;
      setCrop({ ...crop, inset: next });
      return;
    }
    case "vecPoint": {
      if (!vectorAnchors) return;
      const by = moveInPiece((e.clientX - g.sx) / view.zoom, (e.clientY - g.sy) / view.zoom, g.from);
      writeVector(g.pull ? pullHandles(g.orig, g.i, { x: g.orig[g.i].x + by.x, y: g.orig[g.i].y + by.y }) : moveAnchor(g.orig, g.i, by.x, by.y), g.started, g.from);
      g.started = true;
      return;
    }
    case "vecHandle": {
      if (!vectorAnchors || !vectorItem) return;
      const at = toPiece(p, vectorItem);
      writeVector((g.alone ? moveHandleAlone : moveHandle)(vectorAnchors, g.i, g.which, at.x, at.y), g.started);
      g.started = true;
      return;
    }
    case "elResize": {
      const dx = (e.clientX - g.sx) / view.zoom;
      const dy = (e.clientY - g.sy) / view.zoom;
      let w = g.rect.w + (g.handle.includes("e") ? dx : g.handle.includes("w") ? -dx : 0);
      let h = g.rect.h + (g.handle.includes("s") ? dy : g.handle.includes("n") ? -dy : 0);
      if (e.shiftKey && g.handle.length === 2) {
        const ratio = g.rect.w / Math.max(1, g.rect.h);
        if (w / ratio > h) h = w / ratio;
        else w = h * ratio;
      }
      w = Math.max(8, Math.round(w));
      h = Math.max(8, Math.round(h));
      const styles: Record<string, string | null> = { width: g.handle === "n" || g.handle === "s" ? g.before.width : `${w}px`, height: g.handle === "e" || g.handle === "w" ? g.before.height : `${h}px` };
      // A positioned element dragged by its left or top handle keeps its other edge where it was.
      if (g.at && g.handle.includes("w")) styles.left = `${Math.round(g.at.left + g.rect.w - w)}px`;
      if (g.at && g.handle.includes("n")) styles.top = `${Math.round(g.at.top + g.rect.h - h)}px`;
      void ask(frameFor(g.board), "style", { target: g.id, styles, key: "resize" });
      // The size, under the element as it is now (its left or top edge moves with those handles).
      const ob = boards.find((b) => b.id === g.board);
      const left = g.rect.x + (g.handle.includes("w") ? g.rect.w - w : 0);
      const top = g.rect.y + (g.handle.includes("n") ? g.rect.h - h : 0);
      setGhost({ label: { text: `${w} × ${h}`, x: (ob?.x ?? 0) + left + w / 2, y: (ob?.y ?? 0) + top + h } });
      return;
    }
  }
}
