/** How long the files above take to be drawn at their real height. */
const SETTLE_MS = 500;

/** Scrolls `el` to the top of `box` and holds it there while the files above it are drawn: their
 *  height was a guess until then, and the difference moved the file just picked. Until the user
 *  scrolls. Returns how to let go. */
export function holdAtTop(el: HTMLElement, box: HTMLElement): () => void {
  const until = performance.now() + SETTLE_MS;
  const go = () => el.scrollIntoView({ block: "start", behavior: "instant" });
  let frame = 0;
  const events = ["wheel", "pointerdown", "keydown"] as const;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const e of events) box.removeEventListener(e, stop);
  };
  const look = () => {
    if (!el.isConnected || performance.now() > until) return stop();
    if (Math.abs(el.getBoundingClientRect().top - box.getBoundingClientRect().top) > 1) go();
    frame = requestAnimationFrame(look);
  };
  for (const e of events) box.addEventListener(e, stop, { passive: true });
  go();
  frame = requestAnimationFrame(look);
  return stop;
}
