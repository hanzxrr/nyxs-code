import { useSyncExternalStore } from "react";
import { applyColorStyle, takesColor } from "@/lib/video/colorPresets";
import { getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import type { Timeline } from "@/lib/video/timelineSchema";

type Notice = { kind: "no-clip" } | { kind: "error"; message: string } | null;
let notice: Notice = null;
const listeners = new Set<() => void>();
const setNotice = (n: Notice) => {
  notice = n;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useColorNotice = () => useSyncExternalStore(subscribe, () => notice);
export const clearColorNotice = () => setNotice(null);

/** Puts a colour style on these clips, in one undo step, with the agent's `effect` style code. */
export function applyColor(style: string, clipIds: string[]): boolean {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!comp) return false;
  const clips = comp.tracks.flatMap((t) => (t.locked ? [] : t.clips)).filter((c) => clipIds.includes(c.id) && takesColor(c));
  if (clips.length === 0) {
    setNotice({ kind: "no-clip" });
    return false;
  }
  let failure: string | null = null;
  const done = timelineActions.apply((tl, compId) => {
    let doc: Timeline = tl;
    for (const c of clips) {
      try {
        doc = applyColorStyle(doc, compId, { clip_id: c.id, style }).timeline;
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
        return tl;
      }
    }
    return doc;
  });
  setNotice(failure ? { kind: "error", message: failure } : null);
  return done && !failure;
}

export function selectedColorClips(): string[] {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!comp) return [];
  const ids = new Set(s.selection.clipIds);
  return comp.tracks.flatMap((t) => t.clips).filter((c) => ids.has(c.id) && takesColor(c)).map((c) => c.id);
}
