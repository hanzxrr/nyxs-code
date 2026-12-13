import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { boundsOf } from "@/lib/artifacts/design/model";
import { savedView, saveView } from "@/lib/artifacts/design/viewport";
import { fitBetweenBars } from "./settings";
import type { DesignScope } from "./scope";

/** The canvas's size, and the view each page keeps. */
export function useCanvasView({ vpRef, setSize, size, items, setView, doc, page, artifactId, viewKey, setViewKey, view }: Pick<DesignScope, "vpRef" | "setSize" | "size" | "items" | "setView" | "doc" | "page" | "artifactId" | "viewKey" | "setViewKey" | "view">) {
  // The canvas's size, for Fit and the view saved per page. The canvas appears once the design
  // has loaded (and again after the single-artboard view), so it's measured whenever it mounts.
  const [vpEl, setVpEl] = useState<HTMLDivElement | null>(null);
  const setVp = useCallback((el: HTMLDivElement | null) => {
    vpRef.current = el;
    setVpEl(el);
  }, [vpRef]);
  useLayoutEffect(() => {
    if (!vpEl) return;
    const measure = () => {
      if (vpEl.clientWidth && vpEl.clientHeight) setSize({ w: vpEl.clientWidth, h: vpEl.clientHeight });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(vpEl);
    measure();
    return () => ro.disconnect();
  }, [vpEl, setSize]);
  const sized = !!vpEl && size.w >= 50;

  const fitAll = useCallback(() => {
    const b = boundsOf(items.map((i) => (i.kind === "artboard" ? { ...i, y: i.y - 40, h: i.h + 40 } : i)));
    if (!b) return setView({ x: size.w / 2, y: size.h / 2, zoom: 1 });
    setView(fitBetweenBars(b, size));
  }, [items, size, setView]);

  // Each page keeps its view this session; one never seen opens fitted.
  const pageKey = doc && page && sized ? `${artifactId}:${page.id}` : "";
  if (pageKey && pageKey !== viewKey) {
    setViewKey(pageKey);
    const saved = savedView(pageKey);
    const b = boundsOf(items.map((i) => (i.kind === "artboard" ? { ...i, y: i.y - 40, h: i.h + 40 } : i)));
    setView(saved ?? (b ? fitBetweenBars(b, size) : { x: size.w / 2, y: size.h / 2, zoom: 1 }));
  }
  useEffect(() => {
    if (!viewKey) return;
    const timer = setTimeout(() => saveView(viewKey, view), 150);
    return () => clearTimeout(timer);
  }, [view, viewKey]);
  return { vpEl, setVp, fitAll };
}
