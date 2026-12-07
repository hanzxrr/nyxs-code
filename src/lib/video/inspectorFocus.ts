import { useSyncExternalStore } from "react";
import { timelineActions } from "./timelineStore";

/** The parts of the inspector a menu entry or the agent can jump to. */
export type InspectorSection = "speed" | "properties";

export interface InspectorFocus {
  clipId: string;
  section: InspectorSection;
  /** Grows with every request, so asking for the same clip twice runs the jump again. */
  at: number;
}

let current: InspectorFocus | null = null;
let seq = 0;
const listeners = new Set<() => void>();

/** Selects the clip, opens the inspector and scrolls it to one of its rows. The clip menu's
 *  Speed entry and the agent's set_view both come through here. */
export function revealClipSection(clipId: string, section: InspectorSection = "speed"): void {
  timelineActions.showProperties(clipId);
  focusInspectorSection(clipId, section);
}

export function focusInspectorSection(clipId: string, section: InspectorSection = "speed"): void {
  current = { clipId, section, at: ++seq };
  for (const listener of listeners) listener();
}

export function subscribeInspectorFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The last jump asked for, or null; components re-render when one is. */
export function useInspectorFocus(): InspectorFocus | null {
  return useSyncExternalStore(subscribeInspectorFocus, () => current, () => null);
}
