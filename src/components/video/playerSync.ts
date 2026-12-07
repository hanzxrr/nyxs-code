import type { ToPlayerMessage } from "@/lib/video/playerProtocol";
import type { Timeline } from "@/lib/video/timelineSchema";

/**
 * How the editor keeps a player iframe on the document without flooding it.
 *
 * Every edit changes the whole `timeline` object, and each `load` makes the page validate the
 * document and redraw the composition. An agent's batch (`apply`, a run of tools, an undo of one)
 * arrives as many edits in a row, so the document is sent at most once every `delayMs` and always
 * with the latest one; while the user drags (a gesture moves the document every pointer move) it
 * goes at most once an animation frame.
 */

/** The document with only the composition on screen: what the player draws, and much less to
 *  validate and clone than every composition of the project. */
export function playerDocument(timeline: Timeline, compositionId: string): Timeline {
  if (timeline.compositions.length <= 1) return timeline;
  const comp = timeline.compositions.find((c) => c.id === compositionId);
  return comp ? { ...timeline, compositions: [comp] } : timeline;
}

export interface LoadSender {
  /** Sends this document (the latest one wins; a burst becomes one `load`). */
  send(timeline: Timeline, compositionId: string, opts?: { now?: boolean }): void;
  /** Sends what is pending right now, if anything. */
  flush(): void;
  /** Drops what is pending (the iframe went away). */
  cancel(): void;
}

export interface LoadSenderOptions {
  /** Edits to send within a frame instead of `delayMs`: a drag. */
  draggin?: () => boolean;
  delayMs?: number;
  /** Test seam. */
  now?: () => number;
}

export const LOAD_COALESCE_MS = 120;

export function createLoadSender(post: (msg: ToPlayerMessage) => void, opts: LoadSenderOptions = {}): LoadSender {
  const delayMs = opts.delayMs ?? LOAD_COALESCE_MS;
  const now = opts.now ?? (() => Date.now());
  const dragging = opts.draggin ?? (() => false);
  let pending: { timeline: Timeline; compositionId: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let raf = 0;
  let lastSent = Number.NEGATIVE_INFINITY;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const send = () => {
    const p = pending;
    clear();
    pending = null;
    if (!p) return;
    lastSent = now();
    post({ type: "load", timeline: playerDocument(p.timeline, p.compositionId), compositionId: p.compositionId });
  };

  const schedule = () => {
    if (dragging()) {
      // One per frame: the pointer moves the document far faster than the player can draw.
      if (!raf && timer === null) raf = requestAnimationFrame(send);
      return;
    }
    if (timer !== null || raf) return;
    const wait = Math.max(0, delayMs - (now() - lastSent));
    if (wait === 0) send();
    else timer = setTimeout(send, wait);
  };

  return {
    send(timeline, compositionId, o) {
      pending = { timeline, compositionId };
      if (o?.now) send();
      else schedule();
    },
    flush: send,
    cancel() {
      clear();
      pending = null;
    },
  };
}