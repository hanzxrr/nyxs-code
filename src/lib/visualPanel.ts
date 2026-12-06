import { useSyncExternalStore } from "react";

/** The visual the chat moved to the side panel ("Show in another panel"), if any. */
export interface PanelVisual {
  id: string;
  src: string;
  title: string;
  /** It's one of the user's artifacts (src/lib/artifacts): the panel shows it with the
   *  artifact's own header (versions, share, rename). */
  artifactId?: string;
  /** The artifact's version shown (an older one while looking through its history). */
  artifactVersion?: number;
}

/** The same visual with the canvas's tools in the page (see CANVAS_SUFFIX in agent/mockup.rs). */
export function canvasSrc(src: string): string {
  return `${src}/canvas`;
}

let current: PanelVisual | null = null;
const listeners = new Set<() => void>();

export function setPanelVisual(next: PanelVisual | null): void {
  if (current?.id === next?.id && current?.src === next?.src) return;
  current = next;
  for (const l of [...listeners]) l();
}

/** The visual in the panel now, outside React (a message being sent). */
export const panelVisualNow = (): PanelVisual | null => current;

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePanelVisual(): PanelVisual | null {
  return useSyncExternalStore(subscribe, () => current);
}
