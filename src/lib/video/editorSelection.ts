import type { ClipType, Composition, Timeline } from "./timelineSchema";
import { clipEnd } from "./timelineSchema";
import { findComment, isResolved } from "./comments";

/**
 * What the user has selected in the video editor, frozen at one moment: the clips, the spot or
 * marker they right-clicked, the playhead and In/Out. The agent gets it as one fixed block of
 * text (`selectionText`), the same in `snapshot` and in a message sent with "Ask Nyxs…", so it
 * never has to guess what "here" means.
 */
export interface VideoSelection {
  slug: string;
  compositionId: string;
  fps: number;
  /** In timeline order. `to` is exclusive. */
  clips: { id: string; type: ClipType; trackId: string; from: number; to: number; label?: string }[];
  /** A spot with no clip under it: a right-click on an empty part of a track. */
  point?: { frame: number; trackId?: string };
  marker?: { id: string; frame: number; label: string };
  /** The timeline note it was asked from ("resolve comment 2"). */
  comment?: { id: string; number: number; frame: number; note: string; resolved: boolean };
  playhead: number;
  inPoint: number | null;
  outPoint: number | null;
}

export interface SelectionInput {
  slug: string;
  clipIds: readonly string[];
  playhead: number;
  inPoint: number | null;
  outPoint: number | null;
  point?: { frame: number; trackId?: string | null };
  markerId?: string | null;
  commentId?: string | null;
}

const LABEL_MAX = 40;

function clipLabel(tl: Timeline, clip: Composition["tracks"][number]["clips"][number]): string | undefined {
  const raw = clip.name ?? (clip.type === "text" ? clip.text : clip.type === "scene" ? clip.exportName : "assetId" in clip ? tl.assets.find((a) => a.id === clip.assetId)?.name : undefined);
  const one = raw?.replace(/\s+/g, " ").trim();
  if (!one) return undefined;
  return one.length > LABEL_MAX ? `${one.slice(0, LABEL_MAX - 1)}…` : one;
}

/** The selection of `comp` as it is now. Ids that no longer exist are left out. */
export function selectionOf(tl: Timeline, comp: Composition, input: SelectionInput): VideoSelection {
  const wanted = new Set(input.clipIds);
  const clips = comp.tracks
    .flatMap((track) => track.clips.filter((c) => wanted.has(c.id)).map((c) => ({ id: c.id, type: c.type, trackId: track.id, from: c.from, to: clipEnd(c), label: clipLabel(tl, c) })))
    .sort((a, b) => a.from - b.from || a.id.localeCompare(b.id));
  const marker = input.markerId ? comp.markers.find((m) => m.id === input.markerId) : undefined;
  const sel: VideoSelection = {
    slug: input.slug,
    compositionId: comp.id,
    fps: comp.fps,
    clips: clips.map(({ label, ...c }) => (label ? { ...c, label } : c)),
    playhead: Math.round(input.playhead),
    inPoint: input.inPoint,
    outPoint: input.outPoint,
  };
  if (input.point) sel.point = { frame: Math.max(0, Math.round(input.point.frame)), ...(input.point.trackId ? { trackId: input.point.trackId } : {}) };
  if (marker) sel.marker = { id: marker.id, frame: marker.frame, label: marker.label };
  const comment = input.commentId ? findComment(comp, input.commentId) : undefined;
  if (comment) sel.comment = { id: comment.id, number: comment.number, frame: comment.frame, note: comment.note, resolved: isResolved(comment) };
  return sel;
}

/** The frames the selection covers, for its label: the clips, else In/Out, else the spot. */
export function selectionSpan(sel: VideoSelection): { from: number; to: number | null } | null {
  if (sel.clips.length) return { from: Math.min(...sel.clips.map((c) => c.from)), to: Math.max(...sel.clips.map((c) => c.to)) };
  if (sel.marker) return { from: sel.marker.frame, to: null };
  if (sel.point) {
    if (sel.inPoint !== null || sel.outPoint !== null) return { from: sel.inPoint ?? 0, to: sel.outPoint };
    return { from: sel.point.frame, to: null };
  }
  return null;
}

/** The fixed block the agent reads: every line is always there, "none" when empty. */
export function selectionText(sel: VideoSelection): string {
  const clips = sel.clips.length
    ? sel.clips.map((c) => `${c.id} ${c.type}${c.label ? ` "${c.label.replace(/"/g, "'")}"` : ""} on track ${c.trackId}, ${c.from}–${c.to}`).join("; ")
    : "none";
  const point = sel.point ? `frame ${sel.point.frame}${sel.point.trackId ? ` on track ${sel.point.trackId}` : ""}` : "none";
  const marker = sel.marker ? `${sel.marker.id} at frame ${sel.marker.frame}${sel.marker.label ? ` "${sel.marker.label.replace(/"/g, "'")}"` : ""}` : "none";
  const comment = sel.comment ? `#${sel.comment.number} at frame ${sel.comment.frame} "${sel.comment.note.replace(/\s+/g, " ").replace(/"/g, "'")}" (${sel.comment.resolved ? "resolved" : "open"})` : "none";
  const inOut = sel.inPoint === null && sel.outPoint === null ? "none" : `${sel.inPoint ?? 0}–${sel.outPoint ?? "end"}`;
  return [
    `Video editor selection: project videos/${sel.slug}, composition ${sel.compositionId} (${sel.fps} fps). Frames; ends are exclusive.`,
    `Clips: ${clips}.`,
    `Point: ${point}.`,
    `Marker: ${marker}.`,
    `Comment: ${comment}.`,
    `Playhead: frame ${sel.playhead}.`,
    `In/out: ${inOut}.`,
  ].join("\n");
}

/** What the model reads for a message sent with "Ask Nyxs…": the block, then the user's words. */
export function withVideoSelection(text: string, sel: VideoSelection | undefined): string {
  return sel ? `${selectionText(sel)}\n\n${text}` : text;
}

/** "Ask Nyxs…" in the editor: the app sends `text` as the user's next message, with `selection`. */
export const VIDEO_ASK_EVENT = "nyxs:video-ask";

export interface VideoAsk {
  text: string;
  selection: VideoSelection;
}

export function askNyxsAboutVideo(ask: VideoAsk): void {
  window.dispatchEvent(new CustomEvent<VideoAsk>(VIDEO_ASK_EVENT, { detail: ask }));
}
