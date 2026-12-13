import { ask } from "@/lib/artifacts/design/boardBridge";
import { editDesign } from "@/lib/artifacts/design/designStore";
import { rectCss, rectRadius } from "@/lib/artifacts/design/rectRadius";
import { boxFrom, fitStroke, pathBounds, shiftPath, snap45 } from "@/lib/artifacts/design/geometry";
import { newId, noteMetrics, SHAPE_FILL, STROKE, strokeOf, type NoteItem, type ShapeItem } from "@/lib/artifacts/design/model";
import { mapItems, newArtboard } from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import type { Gesture } from "./types";
import { DRAG_PX } from "./settings";
import type { DesignScope } from "./scope";

export async function createPiece(g: Extract<Gesture, { kind: "create" }>, x1: number, y1: number, shift: boolean, env: Pick<DesignScope, "page" | "doc" | "view" | "tool" | "setSel" | "setTool" | "addBoardFile" | "flash" | "t" | "insertIntoBoard" | "roomFor" | "noteStepRef" | "setEditingNote" | "shape" | "artifactId">) {
  const { page, doc, view, tool, setSel, setTool, addBoardFile, flash, t, insertIntoBoard, roomFor, noteStepRef, setEditingNote, shape, artifactId } = env;
  const pg = page;
  if (!pg || !doc) return;
  const clickOnly = Math.hypot((x1 - g.x0) * view.zoom, (y1 - g.y0) * view.zoom) < (tool === "artboard" ? 8 : DRAG_PX);
  let box = boxFrom(g.x0, g.y0, x1, y1);
  if (shift && !clickOnly && tool !== "artboard") {
    const s = Math.max(box.w, box.h);
    box = { x: x1 < g.x0 ? g.x0 - s : g.x0, y: y1 < g.y0 ? g.y0 - s : g.y0, w: s, h: s };
  }
  const pick = (ids: string[]) => setSel({ items: ids, el: null });
  // Back to Select first: the artboard's engine then picks and edits what's placed
  // (with a drawing tool on, it would close the text it opens).
  setTool("select");
  if (tool === "artboard") {
    const b = newArtboard(doc, pg.id, clickOnly ? { x: g.x0, y: g.y0 } : box);
    if (!(await addBoardFile(b.id))) return;
    editDesign((d) => mapItems(d, pg.id, (list) => [...list, b]));
    pick([b.id]);
    flash(t.artboardAdded.replace("{title}", b.title));
  } else if (tool === "note" || tool === "text") {
    if (tool === "text" && g.board) {
      await insertIntoBoard(g.board, '<div style="font-size:16px; line-height:1">Your text here</div>', g.x0, g.y0, true);
    } else {
      const n: NoteItem =
        tool === "note"
          ? { kind: "note", id: newId("note"), style: "note", x: g.x0, y: g.y0, w: 240, h: noteMetrics(14, "note").minH, text: "", size: 14, color: "default", fill: "default" }
          : { kind: "note", id: newId("note"), style: "title1", x: g.x0, y: g.y0, w: 240, h: 30, text: "", size: 24, color: "default", fill: "default" };
      if (!roomFor(1)) return;
      editDesign((d) => mapItems(d, pg.id, (list) => [...list, n]));
      pick([n.id]);
      // A new note's text belongs to the step that made it.
      noteStepRef.current = n.id;
      setEditingNote(n.id);
    }
  } else if (tool === "shape") {
    const kind = shape;
    if (kind === "rect" || kind === "oval") {
      const w = clickOnly ? (kind === "rect" ? 120 : 96) : Math.max(2, box.w);
      const h = clickOnly ? (kind === "rect" ? 120 : 96) : Math.max(2, box.h);
      const x = clickOnly ? g.x0 : box.x;
      const y = clickOnly ? g.y0 : box.y;
      if (g.board) {
        const html =
          kind === "rect"
            ? `<div style="display:flex; flex-direction:column; width:${Math.round(w)}px; height:${Math.round(h)}px; background-color:${SHAPE_FILL}; border-radius:${rectRadius(artifactId)}px"></div>`
            : `<div style="display:flex; align-items:center; justify-content:center; width:${Math.round(w)}px; height:${Math.round(h)}px; background-color:${SHAPE_FILL}; border-radius:50%"></div>`;
        await insertIntoBoard(g.board, html, x, y);
      } else {
        const css = kind === "rect" ? rectCss(artifactId) : undefined;
        const s: ShapeItem = { kind: "shape", id: newId("shape"), shape: kind, x, y, w, h, color: "default", ...(css ? { css } : {}) };
        if (!roomFor(1)) return;
        editDesign((d) => mapItems(d, pg.id, (list) => [...list, s]));
        pick([s.id]);
      }
    } else {
      let ex = clickOnly ? g.x0 + 160 : x1;
      let ey = clickOnly ? g.y0 : y1;
      if (shift && !clickOnly) [ex, ey] = snap45(g.x0, g.y0, x1, y1);
      if (g.board) {
        const minX = Math.min(g.x0, ex) - 8;
        const minY = Math.min(g.y0, ey) - 8;
        const w = Math.abs(ex - g.x0) + 16;
        const h = Math.abs(ey - g.y0) + 16;
        const head = kind === "arrow" ? `<defs><marker id="${newId("a")}" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="5" markerHeight="5" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M0 0 L4 2 L0 4 Z" fill="${STROKE}"/></marker></defs>` : "";
        const markerId = head ? /id="([^"]+)"/.exec(head)?.[1] : "";
        const html = `<svg width="${Math.round(w)}" height="${Math.round(h)}" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}" style="overflow:visible">${head}<path d="M${Math.round(g.x0 - minX)} ${Math.round(g.y0 - minY)} L${Math.round(ex - minX)} ${Math.round(ey - minY)}" fill="none" stroke="${STROKE}" stroke-width="4" stroke-linecap="round"${markerId ? ` marker-end="url(#${markerId})"` : ""}/></svg>`;
        await insertIntoBoard(g.board, html, minX, minY);
      } else {
        const s: ShapeItem = { kind: "shape", id: newId("shape"), shape: kind, x: g.x0, y: g.y0, w: 0, h: 0, x2: ex - g.x0, y2: ey - g.y0, color: "default", ...(kind === "arrow" ? { headEnd: "filled" as const } : {}) };
        if (!roomFor(1)) return;
        editDesign((d) => mapItems(d, pg.id, (list) => [...list, s]));
        pick([s.id]);
      }
    }
  }
}

export async function createStroke(g: Extract<Gesture, { kind: "pen" }>, env: Pick<DesignScope, "page" | "view" | "flash" | "t" | "pencil" | "roomFor">) {
  const { page, view, flash, t, pencil, roomFor } = env;
  if (!page || g.pts.length < 1) return;
  // A stroke up to 8000 px across, simplified harder (×1, ×4, ×16) until its path fits in
  // 24 000 characters; past that it isn't kept.
  const span = (k: 0 | 1) => Math.max(...g.pts.map((p) => p[k])) - Math.min(...g.pts.map((p) => p[k]));
  const fits = span(0) <= 8000 && span(1) <= 8000;
  let d = fits ? [1, 4, 16].map((f) => fitStroke(g.pts, (f * 1.25) / view.zoom)).find((x) => x.length <= 24000) : undefined;
  // On the canvas, a stroke no curve fits is kept as a line through up to 1500 of its points.
  if (!d && fits && !g.board) {
    const every = Math.max(1, Math.ceil(g.pts.length / 1500));
    const kept = g.pts.filter((_, n) => n % every === 0 || n === g.pts.length - 1);
    const line = kept.map(([x, y], n) => `${n ? "L" : "M"}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`).join(" ");
    if (line.length <= 24000) d = line;
  }
  if (!d) return flash(t.pathTooLarge);
  const b = pathBounds(d);
  const css: Record<string, string> = { "stroke-width": String(pencil.width), ...(pencil.style !== "solid" ? { "stroke-style": pencil.style } : {}) };
  if (g.board) {
    const ox = b.x - g.board.x;
    const oy = b.y - g.board.y;
    const w = Math.max(2, b.w);
    const h = Math.max(2, b.h);
    const dash = pencil.style === "dashed" ? ` stroke-dasharray="${3 * pencil.width} ${3 * pencil.width}"` : pencil.style === "dotted" ? ` stroke-dasharray="1 ${2 * pencil.width + 1}"` : "";
    const html = `<svg width="${Math.round(w)}" height="${Math.round(h)}" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}" preserveAspectRatio="none" style="overflow:visible; fill:none"><path d="${shiftPath(d, -b.x, -b.y)}" fill="none" stroke="${strokeOf(pencil.color)}" stroke-width="${pencil.width}" stroke-linecap="round" stroke-linejoin="round"${dash}/></svg>`;
    await ask(frameFor(g.board.id), "insert", { html, x: ox, y: oy });
    return;
  }
  if (!roomFor(1)) return;
  const s: ShapeItem = { kind: "shape", id: newId("shape"), shape: "pen", x: b.x, y: b.y, w: Math.max(2, b.w), h: Math.max(2, b.h), d: shiftPath(d, -b.x, -b.y), color: pencil.color, css };
  editDesign((doc2) => mapItems(doc2, page.id, (list) => [...list, s]));
}
