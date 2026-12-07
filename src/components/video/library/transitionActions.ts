import { useSyncExternalStore } from "react";
import { setTransition } from "@/lib/video/agentEdits";
import { getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import type { Clip, Timeline } from "@/lib/video/timelineSchema";
import { presetTransition, transitionPreset } from "@/lib/video/transitionPresets";

export const takesTransition = (clip: Clip) => clip.type !== "audio";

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
export const useTransitionNotice = () => useSyncExternalStore(subscribe, () => notice);
export const clearTransitionNotice = () => setNotice(null);

/** Sets a card's transition into these clips, in one undo step, with the agent's `set_transition`
 *  code (half a second, the card's direction). */
export function applyTransition(presetId: string, clipIds: string[]): boolean {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  const preset = transitionPreset(presetId);
  if (!comp || !preset) return false;
  const clips = comp.tracks.flatMap((t) => (t.locked ? [] : t.clips)).filter((c) => clipIds.includes(c.id) && takesTransition(c));
  if (clips.length === 0) {
    setNotice({ kind: "no-clip" });
    return false;
  }
  let failure: string | null = null;
  const done = timelineActions.apply((tl, compId) => {
    let doc: Timeline = tl;
    for (const c of clips) {
      try {
        doc = setTransition(doc, compId, { clip_id: c.id, ...presetTransition(preset) }).timeline;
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

export function selectedTransitionClips(): string[] {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!comp) return [];
  const ids = new Set(s.selection.clipIds);
  return comp.tracks.flatMap((t) => t.clips).filter((c) => ids.has(c.id) && takesTransition(c)).map((c) => c.id);
}
