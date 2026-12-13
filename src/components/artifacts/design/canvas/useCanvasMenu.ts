import { useEffect, useLayoutEffect, useRef } from "react";
import type { DesignScope } from "./scope";

/** Right click on the canvas. */
export function useCanvasMenu({ openMenuAt, rootRef, gestureRef, vpRef }: Pick<DesignScope, "openMenuAt" | "rootRef" | "gestureRef" | "vpRef">) {
  // Right click: the editor's own menus, never the webview's.
  const pendingMenu = useRef<{ x: number; y: number } | null>(null);
  const openMenuRef = useRef(openMenuAt);
  useLayoutEffect(() => {
    openMenuRef.current = openMenuAt;
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      e.preventDefault();
      // It comes before or after the button's release, depending on the system.
      const g = gestureRef.current;
      let at = pendingMenu.current;
      if (g?.kind === "pan" && g.menu) {
        at = g.moved ? null : g.menu;
        g.menu = undefined;
      }
      pendingMenu.current = null;
      if (at && vpRef.current?.contains(target)) openMenuRef.current(at.x, at.y);
    };
    root.addEventListener("contextmenu", onMenu, true);
    return () => root.removeEventListener("contextmenu", onMenu, true);
  }, [gestureRef, rootRef, vpRef]);
  return { pendingMenu };
}
