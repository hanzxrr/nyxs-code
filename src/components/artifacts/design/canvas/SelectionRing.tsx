import type { CSSProperties } from "react";
import { resizeCursor, rotateCursor } from "@/lib/artifacts/design/cursors";
import type { Box } from "@/lib/artifacts/design/geometry";
import type { View } from "@/lib/artifacts/design/viewport";
import type { Handle } from "./types";
import { HANDLE, coarsePointer } from "./settings";

/** The ring around what's selected, with its corner handles (12 px), edge strips (8 px) and, for
 *  a shape, the rotation zones beyond its corners. */
export function SelectionRing({
  box,
  view,
  color = "#2a78d6",
  rotate,
  corners,
  edges,
  noteSides,
  rotatable,
  hideRing,
  onResize,
  onRotate,
}: {
  box: Box;
  view: View;
  color?: string;
  rotate?: number;
  corners: boolean;
  edges: boolean;
  noteSides?: boolean;
  rotatable?: boolean;
  hideRing?: boolean;
  onResize: (e: React.PointerEvent, h: Handle) => void;
  onRotate?: (e: React.PointerEvent) => void;
}) {
  const x = box.x * view.zoom + view.x;
  const y = box.y * view.zoom + view.y;
  const w = box.w * view.zoom;
  const h = box.h * view.zoom;
  // The square shows at 12 px; it answers the pointer over a bigger area (up to 24 px, half the
  // shorter side), and 40 px under a finger.
  const grip = coarsePointer() ? 40 : Math.max(HANDLE, Math.min(24, Math.min(w, h) / 2));
  const corner = (hd: Handle, cx: number, cy: number) => (
    <div
      key={hd}
      onPointerDown={(e) => onResize(e, hd)}
      className="pointer-events-auto absolute flex items-center justify-center"
      style={{ left: cx - grip / 2, top: cy - grip / 2, width: grip, height: grip, cursor: resizeCursor(hd, rotate) }}
    >
      <div className="rounded-[1px] bg-white" style={{ width: HANDLE, height: HANDLE, outline: `2px solid ${color}`, outlineOffset: -2 }} />
    </div>
  );
  const edge = (hd: Handle) => {
    const s: CSSProperties = hd === "n" || hd === "s" ? { left: HANDLE / 2, width: Math.max(0, w - HANDLE), height: 8, top: (hd === "n" ? 0 : h) - 4, cursor: resizeCursor(hd, rotate) } : { top: HANDLE / 2, height: Math.max(0, h - HANDLE), width: 8, left: (hd === "w" ? 0 : w) - 4, cursor: resizeCursor(hd, rotate) };
    return <div key={hd} onPointerDown={(e) => onResize(e, hd)} className="pointer-events-auto absolute" style={s} />;
  };
  const reach = grip / 2 + 16;
  return (
    <div className="absolute" style={{ left: x, top: y, width: w, height: h, transform: rotate ? `rotate(${rotate}deg)` : undefined }}>
      {!hideRing && <div className="absolute inset-0" style={{ outline: `2px solid ${color}` }} />}
      {rotatable &&
        onRotate &&
        (
          [
            ["nw", -reach, -reach],
            ["ne", w, -reach],
            ["sw", -reach, h],
            ["se", w, h],
          ] as const
        ).map(([at, lx, ly]) => <div key={at} onPointerDown={onRotate} className="pointer-events-auto absolute" style={{ left: lx, top: ly, width: reach, height: reach, cursor: rotateCursor(at, rotate) }} />)}
      {/* A side gets its strip only when it's at least 24 px long on screen. */}
      {edges && (["n", "s", "e", "w"] as const).filter((hd) => ((hd === "n" || hd === "s") ? w : h) >= 24).map(edge)}
      {noteSides && (["e", "w"] as const).map(edge)}
      {corners &&
        !noteSides &&
        [corner("nw", 0, 0), corner("ne", w, 0), corner("sw", 0, h), corner("se", w, h)]}
    </div>
  );
}
