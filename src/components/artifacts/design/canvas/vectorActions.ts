import { ask } from "@/lib/artifacts/design/boardBridge";
import { editDesign } from "@/lib/artifacts/design/designStore";
import type { CanvasItem } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import { anchorsBounds, insertAnchor, nearestOnPath, parsePath, shiftAnchors, writePath, type Anchor } from "@/lib/artifacts/design/vector";
import { cornerOf, toPiece, type PlacedBox } from "@/lib/artifacts/design/pieceSpace";
import type { DesignScope } from "./scope";

// `anchors` count from the corner of `origin` (the stroke as it was when they were read); the
// stroke's box then follows them.
export function writeAnchors(anchors: Anchor[], merge: boolean, origin: PlacedBox | undefined, env: Pick<DesignScope, "boardPathItem" | "boardPath" | "setBoardPath" | "vectorItem" | "page">) {
  const { boardPathItem, boardPath, setBoardPath, vectorItem, page } = env;
  if (boardPathItem && boardPath) {
    // In the page: the points stay in the drawing's own units; one drag is one undo step.
    const d = writePath(anchors);
    setBoardPath({ ...boardPath, d });
    void ask(frameFor(boardPath.board), "setPath", { target: boardPath.id, d, key: `vector-${boardPath.id}` });
    return;
  }
  if (!vectorItem || !page) return;
  const b = anchorsBounds(anchors);
  const size = { w: Math.max(2, b.w), h: Math.max(2, b.h) };
  const at = cornerOf({ x: b.x, y: b.y, ...size }, origin ?? vectorItem);
  const d = writePath(shiftAnchors(anchors, -b.x, -b.y));
  editDesign((doc2) => patchItems(doc2, page.id, [vectorItem.id], (i) => ({ ...i, ...at, ...size, d }) as CanvasItem), { merge });
}

// A drawing of one path in an artboard (double-clicked): its points, when they can be edited.
export async function editBoardPath(board: string, id: string, env: Pick<DesignScope, "boards" | "flash" | "t" | "setBoardPath" | "setVector">) {
  const { boards, flash, t, setBoardPath, setVector } = env;
  const b = boards.find((x) => x.id === board);
  if (!b) return;
  const info = await ask<{ d: string; x: number; y: number } | null>(frameFor(board), "pathInfo", { target: id });
  const anchors = info ? parsePath(info.d) : null;
  if (!info || !anchors) return flash(t.pathNotEditable);
  setBoardPath({ board, id, x: b.x + info.x, y: b.y + info.y, d: info.d });
  setVector({ id: `path:${id}`, point: 0 });
  flash(t.editingPoints.replace("{count}", String(anchors.length)));
}

// A press on the stroke between points adds one there, already held to drag.
export function addPointOnStroke(e: React.PointerEvent, env: Pick<DesignScope, "vectorAnchors" | "vectorItem" | "toCanvasPt" | "view" | "writeVector" | "setVector" | "setStrokeHover" | "setSpoken" | "t" | "vpRef" | "startGesture">): boolean {
  const { vectorAnchors, vectorItem, toCanvasPt, view, writeVector, setVector, setStrokeHover, setSpoken, t, vpRef, startGesture } = env;
  if (!vectorAnchors || !vectorItem) return false;
  const p = toCanvasPt(e.clientX, e.clientY);
  const hit = nearestOnPath(vectorAnchors, toPiece(p, vectorItem), 6 / view.zoom);
  if (!hit) return false;
  const next = insertAnchor(vectorAnchors, hit.seg, hit.t);
  writeVector(next, false, vectorItem);
  setVector((v) => (v ? { ...v, point: hit.seg + 1, handle: undefined } : v));
  setStrokeHover(null);
  setSpoken(t.pointAdded);
  vpRef.current?.setPointerCapture(e.pointerId);
  startGesture({ kind: "vecPoint", i: hit.seg + 1, sx: e.clientX, sy: e.clientY, orig: next, from: vectorItem, started: true });
  return true;
}
