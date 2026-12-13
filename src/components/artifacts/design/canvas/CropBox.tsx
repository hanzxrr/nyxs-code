import { resizeCursor } from "@/lib/artifacts/design/cursors";
import type { Box } from "@/lib/artifacts/design/geometry";
import type { View } from "@/lib/artifacts/design/viewport";
import type { Handle, Inset } from "./types";

/** A picture being cropped: the whole picture dimmed, the part kept in a frame with
 *  handles on its corners and edges. */
export function CropBox({ rect, inset, view, onHandle }: { rect: Box; inset: Inset; view: View; onHandle: (e: React.PointerEvent, h: Handle) => void }) {
  const x = rect.x * view.zoom + view.x;
  const y = rect.y * view.zoom + view.y;
  const [tp, r, b, l] = inset.map((v) => v * view.zoom);
  const w = rect.w * view.zoom;
  const h = rect.h * view.zoom;
  const box = { left: x + l, top: y + tp, width: Math.max(1, w - l - r), height: Math.max(1, h - tp - b) };
  const handles: [Handle, number, number][] = [
    ["nw", 0, 0],
    ["n", 0.5, 0],
    ["ne", 1, 0],
    ["e", 1, 0.5],
    ["se", 1, 1],
    ["s", 0.5, 1],
    ["sw", 0, 1],
    ["w", 0, 0.5],
  ];
  return (
    <>
      <div className="absolute" style={{ left: x, top: y, width: w, height: h, outline: "1px dashed #2a78d6" }} />
      <div className="absolute" style={{ ...box, outline: "2px solid #2a78d6", boxShadow: "0 0 0 9999px rgba(0,0,0,0.35)", clipPath: `inset(-9999px)` }} />
      {handles.map(([hd, fx, fy]) => (
        <div
          key={hd}
          onPointerDown={(e) => onHandle(e, hd)}
          className="pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-[1px] bg-white"
          style={{ left: box.left + box.width * fx, top: box.top + box.height * fy, outline: "2px solid #2a78d6", outlineOffset: -2, cursor: resizeCursor(hd) }}
        />
      ))}
    </>
  );
}
