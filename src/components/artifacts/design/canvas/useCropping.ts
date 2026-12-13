import { useLayoutEffect } from "react";
import { ask } from "@/lib/artifacts/design/boardBridge";
import { editDesign } from "@/lib/artifacts/design/designStore";
import type { CanvasItem, ShapeItem, MediaCrop } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { tidyCrop } from "@/lib/artifacts/design/mediaCrop";
import { frameFor } from "@/lib/artifacts/design/frames";
import type { Inset } from "./types";
import type { DesignScope } from "./scope";

/** Cropping a picture inside an artboard, or a picture or video of the canvas. */
export function useCropping({ sel, crop, setCrop, setSpoken, t, flash, latestRef, items, pieceCrop, cropStepRef, setSel, setPieceCrop, page, cropDragRef }: Pick<DesignScope, "sel" | "crop" | "setCrop" | "setSpoken" | "t" | "flash" | "latestRef" | "items" | "pieceCrop" | "cropStepRef" | "setSel" | "setPieceCrop" | "page" | "cropDragRef">) {
  const startCrop = () => {
    const el = sel.el;
    if (!el || (el.info.tag !== "img" && el.info.tag !== "video") || el.info.locked) return;
    if (crop) return finishCrop();
    const m = /clip-path\s*:\s*inset\(([^)]*)\)/i.exec(el.info.inline);
    const nums = (m?.[1] ?? "").split(/\s+/).map((v) => parseFloat(v) || 0);
    const inset: Inset = [nums[0] ?? 0, nums[1] ?? nums[0] ?? 0, nums[2] ?? nums[0] ?? 0, nums[3] ?? nums[1] ?? nums[0] ?? 0];
    setCrop({ board: el.board, id: el.info.id, rect: el.info.rect, inset });
    setSpoken(t.croppingHelp);
  };
  const finishCrop = () => {
    if (!crop) return;
    const [tp, r, b, l] = crop.inset.map((v) => Math.round(v));
    const none = tp + r + b + l === 0;
    void ask(frameFor(crop.board), "style", { target: crop.id, styles: { clipPath: none ? null : `inset(${tp}px ${r}px ${b}px ${l}px)` }, key: "crop" });
    flash(none ? t.cropRemoved : t.cropped);
    setCrop(null);
  };
  useLayoutEffect(() => {
    latestRef.current.startCrop = startCrop;
  });
  const mediaPiece = (id: string | null) => items.find((i): i is ShapeItem => i.kind === "shape" && i.id === id && (i.shape === "image" || i.shape === "video"));
  const startPieceCrop = (id: string) => {
    const it = mediaPiece(id);
    if (!it) return;
    if (it.locked) return flash(t.lockedUnlockFirst);
    if (pieceCrop === id) return finishPieceCrop();
    cropStepRef.current = false;
    setSel({ items: [id], el: null });
    setPieceCrop(id);
    setSpoken(t.pieceCropHelp);
  };
  const setPieceCropTo = (next: MediaCrop) => {
    if (!pieceCrop || !page) return;
    const crop = tidyCrop(next);
    editDesign((d) => patchItems(d, page.id, [pieceCrop], (i) => ({ ...i, crop }) as CanvasItem), { merge: cropStepRef.current });
    cropStepRef.current = true;
  };
  const finishPieceCrop = () => {
    if (!pieceCrop) return;
    setPieceCrop(null);
    cropDragRef.current = null;
    flash(mediaPiece(pieceCrop)?.crop ? t.cropped : t.cropRemoved);
  };
  // Choosing something else ends a crop.
  if (pieceCrop && !(sel.items.length === 1 && sel.items[0] === pieceCrop && mediaPiece(pieceCrop))) queueMicrotask(() => setPieceCrop(null));
  return { startCrop, finishCrop, mediaPiece, startPieceCrop, setPieceCropTo, finishPieceCrop };
}
