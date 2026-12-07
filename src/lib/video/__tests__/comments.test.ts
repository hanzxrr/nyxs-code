import { describe, expect, it } from "vitest";
import { emptyTimeline } from "@/lib/video/timelineSchema";
import {
  addComment,
  addCommentTo,
  commentsOf,
  commentsText,
  findComment,
  moveComment,
  openComments,
  removeComment,
  removeCommentIn,
  reopenComment,
  resolveComment,
  resolveCommentIn,
  sortedComments,
  updateCommentNote,
} from "@/lib/video/comments";

const comp = () => emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 600 }).compositions[0];

describe("addComment", () => {
  it("numbers from 1 and keeps the number after a neighbor is deleted", () => {
    let c = comp();
    const a = addComment(c, { frame: 132, note: "este corte se siente lento", author: "user", now: 1000 });
    c = a.composition;
    const b = addComment(c, { frame: 300, note: "falta el logo", author: "user", now: 2000 });
    c = b.composition;
    expect([a.comment.number, b.comment.number]).toEqual([1, 2]);
    c = removeComment(c, 1);
    const d = addComment(c, { frame: 10, note: "revisar el zoom", author: "agent", now: 3000 });
    expect(d.comment.number).toBe(3);
  });

  it("rounds the frame, trims the note and starts with no resolution", () => {
    const { comment } = addComment(comp(), { frame: 12.6, note: "  hola  ", author: "user", now: 5 });
    expect(comment).toMatchObject({ frame: 13, note: "hola", author: "user", createdAt: 5 });
    expect(comment.resolution).toBeUndefined();
  });

  it("does not touch the composition it was given", () => {
    const c = comp();
    addComment(c, { frame: 10, note: "x", author: "user" });
    expect(commentsOf(c)).toEqual([]);
  });
});

describe("finding and resolving", () => {
  const withTwo = () => {
    let c = comp();
    c = addComment(c, { frame: 100, note: "uno", author: "user", now: 1 }).composition;
    c = addComment(c, { frame: 200, note: "dos", author: "user", now: 2 }).composition;
    return c;
  };

  it("finds by number, #number and id", () => {
    const c = withTwo();
    const two = commentsOf(c)[1];
    expect(findComment(c, 2)?.id).toBe(two.id);
    expect(findComment(c, "#2")?.id).toBe(two.id);
    expect(findComment(c, two.id)?.id).toBe(two.id);
    expect(findComment(c, 9)).toBeUndefined();
  });

  it("resolves with who did it and what changed, leaving other comments alone", () => {
    const c = resolveComment(withTwo(), 1, "agent", " acorté el plano 0,4 s ", 900);
    const [one, two] = commentsOf(c);
    expect(one.resolution).toEqual({ by: "agent", at: 900, what: "acorté el plano 0,4 s" });
    expect(two.resolution).toBeUndefined();
    expect(openComments(c).map((x) => x.number)).toEqual([2]);
  });

  it("reopens a resolved comment", () => {
    const c = reopenComment(resolveComment(withTwo(), 1, "user"), 1);
    expect(commentsOf(c)[0].resolution).toBeUndefined();
  });

  it("edits the note and moves the comment", () => {
    const c = moveComment(updateCommentNote(withTwo(), 2, "  tercero  "), 2, -4);
    const two = findComment(c, 2)!;
    expect([two.note, two.frame]).toEqual(["tercero", 0]);
  });

  it("returns the same composition when the ref matches nothing", () => {
    const c = withTwo();
    expect(resolveComment(c, 9, "agent")).toBe(c);
    expect(removeComment(c, 9)).toBe(c);
  });
});

describe("sortedComments", () => {
  it("orders by frame, then by number, without touching the stored order", () => {
    let c = comp();
    c = addComment(c, { frame: 300, note: "b", author: "user" }).composition;
    c = addComment(c, { frame: 100, note: "a", author: "user" }).composition;
    expect(sortedComments(c).map((x) => x.note)).toEqual(["a", "b"]);
    expect(commentsOf(c).map((x) => x.note)).toEqual(["b", "a"]);
  });
});

describe("commentsText", () => {
  it("is always one line with the same shape, and says none when empty", () => {
    expect(commentsText(comp())).toBe("Comments: none.");
  });

  it("lists number, frame, note and state", () => {
    let c = comp();
    c = addComment(c, { frame: 132, note: "este corte se siente lento", author: "user", now: 1 }).composition;
    c = addComment(c, { frame: 300, note: "falta el logo", author: "user", now: 2 }).composition;
    c = resolveComment(c, 2, "agent", "adelanté el logo 12 fotogramas", 3);
    expect(commentsText(c)).toBe(
      'Comments: #1 at frame 132 "este corte se siente lento" (open, from the user); #2 at frame 300 "falta el logo" (resolved by the agent: "adelanté el logo 12 fotogramas").',
    );
  });

  it("keeps a note on one line, with its quotes closed", () => {
    let c = comp();
    c = addComment(c, { frame: 5, note: 'dice "hola"\ny adiós', author: "agent", now: 1 }).composition;
    const text = commentsText(c);
    expect(text.split("\n")).toHaveLength(1);
    expect(text).toContain(`"dice 'hola' y adiós" (open, from the agent)`);
  });
});

describe("timeline-level versions", () => {
  it("add, resolve and remove on a timeline, by composition id", () => {
    const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
    const added = addCommentTo(tl, "Main", { frame: 40, note: "hola", author: "agent", now: 7 });
    expect(added.comment?.number).toBe(1);
    expect(commentsOf(added.timeline.compositions[0])).toHaveLength(1);
    const resolved = resolveCommentIn(added.timeline, "Main", "#1", "agent", "hecho", 8);
    expect(commentsOf(resolved.compositions[0])[0].resolution?.what).toBe("hecho");
    const removed = removeCommentIn(resolved, "Main", "#1");
    expect(commentsOf(removed.compositions[0])).toEqual([]);
  });
});
