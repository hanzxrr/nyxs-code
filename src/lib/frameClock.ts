/**
 * One clock for every animation that goes on and on (spinners, the working orb, a theme's shader, the
 * mascots). Whatever moves, however small, makes the window be put together again, and the screen's own
 * pace is far more than these need: on a 240 Hz screen one spinner kept three quarters of a CPU core busy
 * in the GPU process, and asking for every frame only to skip most of them still cost three times what
 * waking up for the ones drawn does (2026-12-12, RTX 5070). Here they all draw in the same few frames.
 *
 * It's for what never ends. A short transition the user is watching keeps the screen's full pace.
 */

export type ClockRate = 30 | 60;

interface Subscriber {
  fps: ClockRate;
  run: (now: number) => void;
}

const subscribers = new Set<Subscriber>();
/** The timer wakes up this long before the frame is due, to be in time for the screen's refresh. */
const EARLY_MS = 4;

let timer: ReturnType<typeof setTimeout> | 0 = 0;
let raf = 0;
let due = 0;
/** Counts the beats while something runs at 60: the ones at 30 draw on the even ones, all together. */
let beat = 0;

const rate = (): ClockRate => {
  for (const s of subscribers) if (s.fps === 60) return 60;
  return 30;
};

function schedule(now: number) {
  const step = 1000 / rate();
  // Late by more than a frame (a busy moment, a hidden window): go on from here instead of catching up.
  due = now - due > step ? now + step : due + step;
  timer = setTimeout(() => {
    timer = 0;
    // A hidden window gets no frames, so the clock stands still there by itself.
    raf = requestAnimationFrame(tick);
  }, Math.max(0, due - now - EARLY_MS));
}

function tick(now: number) {
  raf = 0;
  if (!subscribers.size) return;
  // At 30 every beat is theirs. Skipping by the beat's parity alone froze them all for good when the
  // last one at 60 left on an odd beat: a new composer's dictation dots draw one frame at 60 and stop,
  // so opening a new session stopped every spinner and shimmer in the sidebar.
  const half = rate() === 60 && ++beat % 2 === 1;
  schedule(now);
  for (const s of [...subscribers]) {
    if (!subscribers.has(s) || (s.fps === 30 && half)) continue;
    try {
      s.run(now);
    } catch (e) {
      // One that fails would fail at every frame: it goes, and the others keep moving.
      subscribers.delete(s);
      console.error("[frame clock] an animation stopped:", e);
    }
  }
}

/** Calls `run` about `fps` times a second, in the same frames as the others, until the answer is called. */
export function onFrame(fps: ClockRate, run: (now: number) => void): () => void {
  const s: Subscriber = { fps, run };
  subscribers.add(s);
  if (!timer && !raf) {
    due = performance.now();
    raf = requestAnimationFrame(tick);
  }
  return () => {
    subscribers.delete(s);
    if (subscribers.size) return;
    clearTimeout(timer || undefined);
    cancelAnimationFrame(raf);
    timer = raf = 0;
  };
}
