// What the ink splash's page (page.ts) and its thread (worker.ts) share: the times of the animation
// and what they tell each other.

/** The values of remocn's InkBloom the user chose; the rest of them are in scene.ts. */
export const RESOLVE_AT = 100;
const SPEED = 1.6;

/** Times are in frames, as InkBloom's: 30 a second, sped up. */
export const FPS = 30 * SPEED;
/** When the drop touches the paper, and when the name is finished. */
export const LANDS_AT = 13;
export const RESOLVED_AT = RESOLVE_AT + 50;
/** How long the finished name stays. */
const REST_MS = 400;
/** How long it all lasts. */
export const INK_MS = (RESOLVED_AT / FPS) * 1000 + REST_MS;

/** What the page tells the thread. Sizes are the window's, in CSS pixels. */
export type InkOrder =
  /** Play as soon as it can; `night`: on the dark paper; `still`: only the finished name, for who
   *  asks for less motion. */
  | { type: "start"; canvas: OffscreenCanvas; width: number; height: number; ratio: number; night: boolean; still: boolean }
  | { type: "resize"; width: number; height: number; ratio: number };

/** What the thread answers: when it started (ms since the epoch: each thread's clock has its own
 *  zero), or that it can't draw. */
export type InkNews = { startedAt: number } | "failed";

export const now = () => performance.timeOrigin + performance.now();
