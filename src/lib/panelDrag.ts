/**
 * Whether the side panel's edge is being dragged. Its width lives on the element until it's let
 * go, with no render on each frame, so what has to act differently meanwhile asks here: a website
 * in the built-in browser follows the edge its own way (`previewDrag.ts`).
 */
let dragging = false;
const listeners = new Set<() => void>();

export function setPanelDragging(on: boolean): void {
  if (dragging === on) return;
  dragging = on;
  if (!on) for (const l of [...listeners]) l();
}

export const isPanelDragging = (): boolean => dragging;

/** Calls `fn` each time the edge is let go. Answers how to stop. */
export function onPanelDragEnd(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
