import { useCallback, useEffect, useLayoutEffect } from "react";
import { wheelZoom, zoomAt } from "@/lib/artifacts/design/viewport";
import type { DesignScope } from "./scope";

/** The wheel over the canvas: it scrolls, zooms, or is left to a note that scrolls. */
export function useCanvasWheel({ vpRef, setView, latestRef, vpEl }: Pick<DesignScope, "vpRef" | "setView" | "latestRef" | "vpEl">) {
  // The wheel scrolls the canvas; with Ctrl (or a pinch) it zooms around the pointer.
  const wheel = useCallback((dx: number, dy: number, ctrl: boolean, clientX: number, clientY: number) => {
    const r = vpRef.current?.getBoundingClientRect();
    if (!r) return;
    setView((v) => (ctrl ? zoomAt(v, wheelZoom(v.zoom, dy), clientX - r.left, clientY - r.top) : { ...v, x: v.x - dx, y: v.y - dy }));
  }, [setView, vpRef]);
  useLayoutEffect(() => {
    latestRef.current.wheel = wheel;
  });
  useEffect(() => {
    const el = vpEl;
    if (!el) return;
    // A gesture keeps its mode while its events come less than 200 ms apart: a pan that runs
    // over a scrolling note keeps panning, and a note's scroll doesn't spill into the canvas.
    let last = { mode: "pan" as "pan" | "zoom" | "native", at: 0 };
    const onWheel = (e: WheelEvent) => {
      // Over a picture being cropped, the wheel zooms it.
      if ((e.target as Element)?.closest?.("[data-piece-crop]")) {
        e.preventDefault();
        latestRef.current.cropWheel(e.deltaY);
        return;
      }
      const now = performance.now();
      const mode = now - last.at < 200 ? last.mode : (e.target as Element)?.closest?.("[data-design-scroll]") ? "native" : e.ctrlKey || e.metaKey ? "zoom" : "pan";
      last = { mode, at: now };
      if (mode === "native") return;
      e.preventDefault();
      const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      wheel(e.deltaX * mult, e.deltaY * mult, mode === "zoom", e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [wheel, vpEl, latestRef]);
}
