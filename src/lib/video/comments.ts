import { newId } from "./timelineBasics";
import type { Composition, Timeline, TimelineComment } from "./timelineSchema";

/**
 * Notes pinned to frames of the timeline ("this cut feels slow"). They belong to the user, the
 * agent reads them and may resolve them, and their `number` never changes, so "#2" always means
 * the same one in the editor, in the snapshot and in a tool call.
 */

export type CommentAuthor = TimelineComment["author"];

export function commentsOf(comp: Composition): TimelineComment[] {
  return comp.comments ?? [];
}

/** Sorted for display: by frame, then by number (stable when two share a frame). */
export function sortedComments(comp: Composition): TimelineComment[] {
  return [...commentsOf(comp)].sort((a, b) => a.frame - b.frame || a.number - b.number);
}

export function openComments(comp: Composition): TimelineComment[] {
  return sortedComments(comp).filter((c) => !c.resolution);
}

export function isResolved(c: TimelineComment): boolean {
  return !!c.resolution;
}

function nextNumber(comp: Composition): number {
  return commentsOf(comp).reduce((max, c) => Math.max(max, c.number), 0) + 1;
}

/** `"#2"`, `"2"`, `"comment-abc"` or `2`. */
export function findComment(comp: Composition, ref: string | number): TimelineComment | undefined {
  if (typeof ref === "number") return commentsOf(comp).find((c) => c.number === ref);
  const text = ref.trim();
  const byId = commentsOf(comp).find((c) => c.id === text);
  if (byId) return byId;
  const n = Number(text.replace(/^#/, ""));
  return Number.isInteger(n) ? commentsOf(comp).find((c) => c.number === n) : undefined;
}

function replace(comp: Composition, comments: TimelineComment[]): Composition {
  return { ...comp, comments };
}

export function addComment(comp: Composition, input: { frame: number; note: string; author: CommentAuthor; now?: number }): { composition: Composition; comment: TimelineComment } {
  const comment: TimelineComment = {
    id: newId("comment"),
    number: nextNumber(comp),
    frame: Math.max(0, Math.round(input.frame)),
    note: input.note.trim(),
    author: input.author,
    createdAt: input.now ?? Date.now(),
  };
  return { composition: replace(comp, [...commentsOf(comp), comment]), comment };
}

/** Resolves it, keeping what changed. Returns the same composition when the ref matches nothing. */
export function resolveComment(comp: Composition, ref: string | number, by: CommentAuthor, what?: string, now = Date.now()): Composition {
  const target = findComment(comp, ref);
  if (!target) return comp;
  const resolved: TimelineComment = {
    ...target,
    resolution: { by, at: now, ...(what?.trim() ? { what: what.trim() } : {}) },
  };
  return replace(comp, commentsOf(comp).map((c) => (c.id === target.id ? resolved : c)));
}

export function reopenComment(comp: Composition, ref: string | number): Composition {
  const target = findComment(comp, ref);
  if (!target) return comp;
  return replace(
    comp,
    commentsOf(comp).map((c) => {
      if (c.id !== target.id) return c;
      const { resolution: _resolution, ...rest } = c;
      return rest;
    }),
  );
}

export function updateCommentNote(comp: Composition, ref: string | number, note: string): Composition {
  const target = findComment(comp, ref);
  if (!target) return comp;
  return replace(
    comp,
    commentsOf(comp).map((c) => (c.id === target.id ? { ...c, note: note.trim() } : c)),
  );
}

export function moveComment(comp: Composition, ref: string | number, frame: number): Composition {
  const target = findComment(comp, ref);
  if (!target) return comp;
  const at = Math.max(0, Math.round(frame));
  return replace(
    comp,
    commentsOf(comp).map((c) => (c.id === target.id ? { ...c, frame: at } : c)),
  );
}

export function removeComment(comp: Composition, ref: string | number): Composition {
  const target = findComment(comp, ref);
  if (!target) return comp;
  return replace(
    comp,
    commentsOf(comp).filter((c) => c.id !== target.id),
  );
}

// Timeline-level versions, for the editor's store and the agent's tools.

function withComp(tl: Timeline, compId: string, fn: (comp: Composition) => Composition): Timeline {
  return { ...tl, compositions: tl.compositions.map((c) => (c.id === compId ? fn(c) : c)) };
}

export function addCommentTo(tl: Timeline, compId: string, input: { frame: number; note: string; author: CommentAuthor; now?: number }): { timeline: Timeline; comment: TimelineComment | null } {
  let comment: TimelineComment | null = null;
  const timeline = withComp(tl, compId, (comp) => {
    const r = addComment(comp, input);
    comment = r.comment;
    return r.composition;
  });
  return { timeline, comment };
}

export function resolveCommentIn(tl: Timeline, compId: string, ref: string | number, by: CommentAuthor, what?: string, now = Date.now()): Timeline {
  return withComp(tl, compId, (comp) => resolveComment(comp, ref, by, what, now));
}

export function reopenCommentIn(tl: Timeline, compId: string, ref: string | number): Timeline {
  return withComp(tl, compId, (comp) => reopenComment(comp, ref));
}

export function updateCommentIn(tl: Timeline, compId: string, ref: string | number, note: string): Timeline {
  return withComp(tl, compId, (comp) => updateCommentNote(comp, ref, note));
}

export function moveCommentIn(tl: Timeline, compId: string, ref: string | number, frame: number): Timeline {
  return withComp(tl, compId, (comp) => moveComment(comp, ref, frame));
}

export function removeCommentIn(tl: Timeline, compId: string, ref: string | number): Timeline {
  return withComp(tl, compId, (comp) => removeComment(comp, ref));
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/"/g, "'");
}

/**
 * The fixed block the agent reads, in `snapshot` and anywhere else: every comment with its
 * number, frame, note and state, "none" when there are none, so its shape never changes.
 */
export function commentsText(comp: Composition): string {
  const all = sortedComments(comp);
  if (!all.length) return "Comments: none.";
  const parts = all.map((c) => {
    const who = c.author === "agent" ? "from the agent" : "from the user";
    const state = c.resolution
      ? `resolved by the ${c.resolution.by === "agent" ? "agent" : "user"}${c.resolution.what ? `: "${oneLine(c.resolution.what)}"` : ""}`
      : `open, ${who}`;
    return `#${c.number} at frame ${c.frame} "${oneLine(c.note)}" (${state})`;
  });
  return `Comments: ${parts.join("; ")}.`;
}
