import { useCallback, useEffect, useRef } from "react";
import type { View } from "@/lib/artifacts/design/viewport";
import type { DesignScope } from "./scope";

/** Glides the view to where it's sent. */
export function useGlide({ latestRef, setView }: Pick<DesignScope, "latestRef" | "setView">) {
  // The view glides to where it's sent (an artboard, a comment, a fit): 300–900 ms
  // by distance, stopped by a press on the canvas, at once with reduced motion.
  const glideRaf = useRef(0);
  const glideView = useCallback((target: View) => {
    cancelAnimationFrame(glideRaf.current);
    const from = latestRef.current.view;
    const d = Math.hypot(target.x - from.x, target.y - from.y) + Math.abs(Math.log2(target.zoom / from.zoom)) * 400;
    if (d < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return setView(target);
    const duration = Math.min(900, Math.max(300, 18 * Math.sqrt(d)));
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      setView({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, zoom: from.zoom * Math.pow(target.zoom / from.zoom, e) });
      if (k < 1) glideRaf.current = requestAnimationFrame(step);
    };
    glideRaf.current = requestAnimationFrame(step);
  }, [latestRef, setView]);
  useEffect(() => () => cancelAnimationFrame(glideRaf.current), []);
  return { glideRaf, glideView };
}
