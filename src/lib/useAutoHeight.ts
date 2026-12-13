import { useLayoutEffect, type RefObject } from "react";

/**
 * Keeps a text box as tall as its text, up to `max` pixels (then it scrolls).
 *
 * The height depends on where the lines wrap, so it's measured again when the box changes width,
 * and never while it has none: minimized, the window shrinks the page until no room is left for
 * the box, and one measured then (the page reloaded, a draft changed) wrapped its placeholder at
 * every letter and stayed that tall once the window was back.
 */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, text: string, max = Infinity): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The observer also reports the height set here: only another width needs a new measure.
    let fittedWidth = 0;
    const fit = () => {
      const width = el.clientWidth;
      if (width === 0 || width === fittedWidth) return;
      fittedWidth = width;
      el.style.height = "auto";
      const height = el.scrollHeight;
      if (max !== Infinity) el.style.overflowY = height > max ? "auto" : "hidden";
      el.style.height = `${Math.min(height, max)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, text, max]);
}
