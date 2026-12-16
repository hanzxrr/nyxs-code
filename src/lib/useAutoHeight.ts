import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Keeps a text box as tall as its text, up to `max` pixels (then it scrolls).
 *
 * The height depends on where the lines wrap, so it's measured again when the box changes width,
 * and never while it has none: minimized, the window shrinks the page until no room is left for
 * the box, and one measured then (the page reloaded, a draft changed) wrapped its placeholder at
 * every letter and stayed that tall once the window was back.
 *
 * One observer watches the width for the box's whole life; a key only measures the text (it used
 * to make and drop an observer on every key).
 */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, text: string, max = Infinity): void {
  // The width last fitted: the observer also reports the height set here, and only another
  // width needs a new measure.
  const fitted = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fitted.current = 0;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== fitted.current) fitHeight(el, max, fitted);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, max]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) fitHeight(el, max, fitted);
  }, [ref, text, max]);
}

function fitHeight(el: HTMLTextAreaElement, max: number, fitted: { current: number }): void {
  const width = el.clientWidth;
  // Text that changed with no width to measure is fitted once the width is back.
  fitted.current = width;
  if (width === 0) return;
  el.style.height = "auto";
  const height = el.scrollHeight;
  if (max !== Infinity) el.style.overflowY = height > max ? "auto" : "hidden";
  el.style.height = `${Math.min(height, max)}px`;
}
