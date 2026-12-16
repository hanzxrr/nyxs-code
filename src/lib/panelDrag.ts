import { useSyncExternalStore } from "react";

/**
 * Whether the side panel's edge is being dragged. A website in the built-in browser is a native
 * webview that Rust moves: following the edge on every frame resized it in another process and
 * the drag stuttered behind the pointer. While this is on, the page stays as a still picture and
 * the webview is placed once, at the width the drag ends on.
 */
let dragging = false;
const listeners = new Set<() => void>();

export function setPanelDragging(on: boolean): void {
  if (dragging === on) return;
  dragging = on;
  for (const l of [...listeners]) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const usePanelDragging = (): boolean => useSyncExternalStore(subscribe, () => dragging, () => false);
