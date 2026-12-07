import { useSyncExternalStore } from "react";
import { applyMotionPreset, isMotionPreset, takesMotion } from "@/lib/video/motionPresets";
import { getPlayhead, getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import type { Timeline } from "@/lib/video/timelineSchema";

/** Why the last camera move from the Motion tab didn't go on, for the tab to show. */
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
export const useMotionNotice = () => useSyncExternalStore(subscribe, () => notice);
export const clearMotionNotice = () => setNotice(null);

/**
 * Puts a camera move on these clips, in one undo step, with the agent's own preset code. `atFrame`
 * (composition frame, the drop point or the playhead) is where a punch zoom lands when it falls
 * inside the clip. Clips that take no camera move (audio, captions, 3D scenes) are skipped.
 */
export function applyMotion(preset: string, clipIds: string[], atFrame = getPlayhead()): boolean {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!comp || !isMotionPreset(preset)) return false;
  const clips = comp.tracks.flatMap((t) => (t.locked ? [] : t.clips)).filter((c) => clipIds.includes(c.id) && takesMotion(c));
  if (clips.length === 0) {
    setNotice({ kind: "no-clip" });
    return false;
  }
  let failure: string | null = null;
  const done = timelineActions.apply((tl, compId) => {
    let doc: Timeline = tl;
    for (const c of clips) {
      const rel = atFrame - c.from;
      try {
        doc = applyMotionPreset(doc, compId, { clip_id: c.id, preset, frame: rel >= 0 && rel < c.durationInFrames ? rel : undefined }).timeline;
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

/** The selected clips a camera move can go on. */
export function selectedMotionClips(): string[] {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!comp) return [];
  const ids = new Set(s.selection.clipIds);
  return comp.tracks.flatMap((t) => t.clips).filter((c) => ids.has(c.id) && takesMotion(c)).map((c) => c.id);
}
