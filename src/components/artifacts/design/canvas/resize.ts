import { parseInline } from "@/lib/artifacts/design/cssProps";
import type { Handle } from "./types";
import type { DesignScope } from "./scope";

export function beginElementResize(e: React.PointerEvent, handle: Handle, env: Pick<DesignScope, "sel" | "vpRef" | "startGesture">) {
  const { sel, vpRef, startGesture } = env;
  e.stopPropagation();
  if (!sel.el) return;
  vpRef.current?.setPointerCapture(e.pointerId);
  const written = Object.fromEntries(parseInline(sel.el.info.inline));
  const cs = sel.el.info.computed;
  const positioned = cs.position === "absolute" || cs.position === "fixed";
  startGesture({
    kind: "elResize",
    board: sel.el.board,
    id: sel.el.info.id,
    handle,
    rect: sel.el.info.rect,
    sx: e.clientX,
    sy: e.clientY,
    before: { width: written.width ?? null, height: written.height ?? null, left: written.left ?? null, top: written.top ?? null },
    at: positioned ? { left: parseFloat(cs.left) || 0, top: parseFloat(cs.top) || 0 } : null,
  });
}

export function beginRotate(e: React.PointerEvent, env: Pick<DesignScope, "oneObject" | "live" | "toCanvasPt" | "vpRef" | "startGesture">) {
  const { oneObject, live, toCanvasPt, vpRef, startGesture } = env;
  e.stopPropagation();
  if (!oneObject) return;
  const b = live(oneObject);
  const p = toCanvasPt(e.clientX, e.clientY);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  vpRef.current?.setPointerCapture(e.pointerId);
  startGesture({ kind: "rotate", id: oneObject.id, cx, cy, a0: (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI, r0: oneObject.rotate ?? 0, started: false });
}
