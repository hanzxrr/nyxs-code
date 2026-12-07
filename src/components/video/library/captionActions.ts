import { useSyncExternalStore } from "react";
import { CaptionsError, captionsClipFor, insertCaptionsClip } from "@/lib/video/captions";
import { captionStyleById, withCaptionStyle, type CaptionStyleDef, type CaptionStyleId } from "@/lib/video/captionStyles";
import { getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import type { Clip, Composition, Timeline } from "@/lib/video/timelineSchema";

/**
 * Applies a ready-made caption style, the same path the Subtitles tab and the agent's `captions`
 * tool take: a captions clip is restyled in place, and a video or audio clip is transcribed and
 * gets a captions clip with that style, in one undo step.
 */

export type CaptionStyleNotice =
  | { kind: "working" }
  | { kind: "error"; reason: "no-clip" | "not-signed-in" | "no-speech" | "no-audio" | "failed"; message?: string }
  | { kind: "done"; words: number; created: boolean }
  | null;

let notice: CaptionStyleNotice = null;
const listeners = new Set<() => void>();
const setNotice = (n: CaptionStyleNotice) => {
  notice = n;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCaptionStyleNotice = () => useSyncExternalStore(subscribe, () => notice);
export const clearCaptionStyleNotice = () => setNotice(null);

function replaceClip(doc: Timeline, compId: string, clipId: string, fn: (clip: Clip, comp: Composition) => Clip): Timeline {
  return {
    ...doc,
    compositions: doc.compositions.map((comp) => {
      if (comp.id !== compId) return comp;
      return {
        ...comp,
        tracks: comp.tracks.map((track) => {
          if (!track.clips.some((c) => c.id === clipId)) return track;
          return { ...track, clips: track.clips.map((c) => (c.id === clipId ? fn(c, comp) : c)) };
        }),
      };
    }),
  };
}

function restyle(doc: Timeline, compId: string, clipId: string, def: CaptionStyleDef): Timeline {
  return replaceClip(doc, compId, clipId, (clip, comp) => (clip.type === "captions" ? withCaptionStyle(clip, def, comp) : clip));
}

/** The clip a card is about: the one it was dropped on, else the selected one. */
function targetClip(clipId: string | undefined): { clip: Clip | undefined; comp: Composition | undefined; compId: string | null; tl: Timeline | null } {
  const s = getTimelineState();
  const tl = s.timeline;
  const compId = s.compositionId;
  const comp = tl && compId ? tl.compositions.find((c) => c.id === compId) : undefined;
  if (!comp) return { clip: undefined, comp, compId, tl };
  const clips = comp.tracks.flatMap((t) => t.clips);
  const clip = clipId ? clips.find((c) => c.id === clipId) : clips.find((c) => s.selection.clipIds.includes(c.id));
  return { clip, comp, compId, tl };
}

export async function applyCaptionStyle(id: CaptionStyleId, clipId?: string): Promise<boolean> {
  const def = captionStyleById(id);
  const { clip, comp, compId, tl } = targetClip(clipId);
  if (!def || !comp || !compId || !tl) {
    setNotice({ kind: "error", reason: "no-clip" });
    return false;
  }

  if (clip?.type === "captions") {
    timelineActions.apply((doc, cid) => restyle(doc, cid, clip.id, def));
    setNotice({ kind: "done", words: clip.captions.length, created: false });
    return true;
  }

  const source = clip && (clip.type === "video" || clip.type === "audio") ? clip : comp.tracks.flatMap((t) => t.clips).find((c) => c.type === "video");
  const project = getTimelineState().project;
  if (!source || (source.type !== "video" && source.type !== "audio") || !project) {
    setNotice({ kind: "error", reason: "no-clip" });
    return false;
  }

  setNotice({ kind: "working" });
  try {
    const r = await captionsClipFor(tl, { workspace: project.workspace, slug: project.slug, compositionId: compId, clipId: source.id });
    const styled = withCaptionStyle(r.clip, def, comp);
    timelineActions.apply((doc, cid) => insertCaptionsClip(doc, cid, styled));
    setNotice({ kind: "done", words: r.words, created: true });
    return true;
  } catch (e) {
    const reason: "no-clip" | "not-signed-in" | "no-speech" | "no-audio" | "failed" =
      e instanceof CaptionsError
        ? e.reason === "not-signed-in" ? "not-signed-in" : e.reason === "empty" ? "no-speech" : e.reason === "no-audio" ? "no-audio" : e.reason === "not-found" ? "no-clip" : "failed"
        : "failed";
    setNotice({ kind: "error", reason, message: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
