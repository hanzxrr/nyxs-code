// The player goes first. What is drawn behind it (the agent's reviews, the scene previews) shares the graphics
// card with it and made it stutter, so while the user plays a video that work waits between one frame and the
// next. The app says it is playing every few seconds (src-tauri/src/video/playing.rs, one mark per window); on
// pause the mark goes and the work carries on at once.
import { marksIn } from "./marks.mjs";

export const PLAYING_PREFIX = "playing-";

export const PRIORITY = {
  /** Without word from the window for this long (it closed, it hung), nothing is playing. */
  staleMs: 10_000,
  /** How soon a pause is noticed. */
  pollMs: 250,
  /** After this long playing without a pause (a loop left running), the agent's reviews go on slowly. */
  longMs: 45_000,
  /** How slowly: one frame this often. */
  trickleMs: 1_000,
  /** A waiting job says so this often: the app's time limits count from the last word. */
  tellMs: 15_000,
};

export const WAITING_STAGE = "waiting for the user to pause the player";
export const SLOW_STAGE = "waiting between frames while the user plays the video";

/** Since when the user has been playing, in the window that started first; null when nothing plays. */
export function playingSince(root, { now = Date.now(), isAlive, staleMs = PRIORITY.staleMs } = {}) {
  const since = marksIn(root, PLAYING_PREFIX, { staleMs, now, isAlive }).map((m) => m.since).filter(Number.isFinite);
  return since.length ? Math.min(...since) : null;
}

/** How long to wait before looking again (0: draw the next frame). `patient` work never draws while it plays. */
export function waitMs({ now, since, lastPass, patient = false }, p = PRIORITY) {
  if (since === null) return 0;
  if (patient || now - since < p.longMs) return p.pollMs;
  return Math.max(0, Math.min(p.pollMs, p.trickleMs - (now - lastPass)));
}

/**
 * Answers `between()`, to await between one frame and the next: it resolves when the next may be drawn.
 * `onWait(stage)` hears that it waits. `hurry()` true means someone waits for this job to end, so it doesn't
 * stop; `leave(heldMs)` is asked while it waits and may throw to abandon the wait.
 */
export function playerPriority({ root, patient = false, onWait = () => {}, hurry = () => false, leave = () => {}, isAlive, tuning = {} }) {
  const p = { ...PRIORITY, ...tuning };
  let lastPass = 0;
  let toldAt = 0;
  let toldFor = null;
  return async function between() {
    const from = Date.now();
    for (;;) {
      const now = Date.now();
      leave(now - from);
      const since = playingSince(root, { now, isAlive, staleMs: p.staleMs });
      const wait = waitMs({ now, since, lastPass, patient }, p);
      if (wait === 0 || hurry()) {
        // Taken before anything else runs, so of several tabs only one draws each time.
        lastPass = now;
        return;
      }
      if (since !== toldFor || now - toldAt >= p.tellMs) {
        toldFor = since;
        toldAt = now;
        onWait(!patient && now - since >= p.longMs ? SLOW_STAGE : WAITING_STAGE);
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  };
}
