import { useSyncExternalStore } from "react";
import type { FrameRange } from "./cutRanges";

/** The frames the Silence button's preview would cut, for the timeline to mark. Kept apart from
 *  the Transcript tab's selection, so one doesn't clear the other. */

let frames: FrameRange[] = [];
const listeners = new Set<() => void>();

export function setSilencePreview(next: FrameRange[]): void {
  if (next.length === frames.length && next.every((r, i) => r[0] === frames[i][0] && r[1] === frames[i][1])) return;
  frames = next;
  for (const l of [...listeners]) l();
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useSilencePreview(): FrameRange[] {
  return useSyncExternalStore(subscribe, () => frames, () => frames);
}
