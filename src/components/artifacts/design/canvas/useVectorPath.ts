import { useLayoutEffect, useState } from "react";
import type { ShapeItem } from "@/lib/artifacts/design/model";
import { anchorsBounds, parsePath, type Anchor } from "@/lib/artifacts/design/vector";
import { writeAnchors, editBoardPath, addPointOnStroke } from "./vectorActions";
import type { PlacedBox } from "@/lib/artifacts/design/pieceSpace";
import type { DesignScope } from "./scope";

/** Editing a path's points: a pencil stroke's, or a drawing's inside an artboard. */
export function useVectorPath({ vector, items, page, boards, flash, t, setVector, latestRef, vpRef, startGesture, toCanvasPt, view, setStrokeHover, setSpoken }: Pick<DesignScope, "vector" | "items" | "page" | "boards" | "flash" | "t" | "setVector" | "latestRef" | "vpRef" | "startGesture" | "toCanvasPt" | "view" | "setStrokeHover" | "setSpoken">) {
  // A drawing's path inside an artboard edits as a stroke would: its points in the page's px,
  // from the drawing's origin on the canvas, written back into the page.
  const [boardPath, setBoardPath] = useState<{ board: string; id: string; x: number; y: number; d: string } | null>(null);
  const pathKey = boardPath ? `path:${boardPath.id}` : null;
  const boardPathItem = ((): ShapeItem | undefined => {
    if (!boardPath || vector?.id !== pathKey) return undefined;
    const a = parsePath(boardPath.d);
    const b = a ? anchorsBounds(a) : { w: 2, h: 2 };
    return { kind: "shape", id: pathKey ?? "", shape: "pen", x: boardPath.x, y: boardPath.y, w: b.w, h: b.h, d: boardPath.d, color: "default" };
  })();
  const vectorItem = boardPathItem ?? (vector ? (items.find((i) => i.id === vector.id && i.kind === "shape" && i.shape === "pen") as ShapeItem | undefined) : undefined);
  const vectorAnchors = vectorItem?.d ? parsePath(vectorItem.d) : null;
  const writeVector = (anchors: Anchor[], merge: boolean, origin?: PlacedBox) => writeAnchors(anchors, merge, origin, { boardPathItem, boardPath, setBoardPath, vectorItem, page });
  const enterBoardVector = (board: string, id: string) => editBoardPath(board, id, { boards, flash, t, setBoardPath, setVector });
  useLayoutEffect(() => {
    latestRef.current.enterBoardVector = (board: string, id: string) => void enterBoardVector(board, id);
    latestRef.current.endBoardVector = (picked: string | null) => {
      if (boardPathItem && boardPath && picked !== boardPath.id) setVector(null);
    };
  });
  const enterVector = (id: string) => {
    const it = items.find((i) => i.id === id);
    if (!it || it.kind !== "shape" || it.shape !== "pen" || it.locked || !it.d || !parsePath(it.d)) return;
    setVector({ id, point: 0 });
    flash(t.editingPoints.replace("{count}", String(parsePath(it.d)!.length)));
  };

  const pressPoint = (e: React.PointerEvent, n: number) => {
    e.stopPropagation();
    if (!vectorAnchors) return;
    vpRef.current?.setPointerCapture(e.pointerId);
    setVector((v) => (v ? { ...v, point: n, handle: undefined } : v));
    if (!vectorItem) return;
    // Alt pulls handles out of the point instead of moving it.
    startGesture({ kind: "vecPoint", i: n, sx: e.clientX, sy: e.clientY, orig: vectorAnchors, from: vectorItem, started: false, pull: e.altKey });
  };
  const pressStroke = (e: React.PointerEvent) => addPointOnStroke(e, { vectorAnchors, vectorItem, toCanvasPt, view, writeVector, setVector, setStrokeHover, setSpoken, t, vpRef, startGesture });
  const pressHandle = (e: React.PointerEvent, which: "in" | "out") => {
    e.stopPropagation();
    if (!vectorAnchors) return;
    vpRef.current?.setPointerCapture(e.pointerId);
    // Alt moves the handle alone, breaking a smooth point.
    startGesture({ kind: "vecHandle", i: Math.min(vector?.point ?? 0, vectorAnchors.length - 1), which, started: false, alone: e.altKey });
  };
  return { boardPath, boardPathItem, vectorItem, vectorAnchors, writeVector, enterVector, pressPoint, pressStroke, pressHandle };
}
