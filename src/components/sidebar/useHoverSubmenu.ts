import { useEffect, useRef, useState } from "react";

/** How long a submenu stays open after the pointer leaves it, so it can travel across the gap. */
const CLOSE_DELAY = 200;

/**
 * Which of a menu's submenus is open on hover. Only one at a time: entering another one's row
 * switches at once, instead of leaving the last one on screen over it until its delay ends.
 * Leaving schedules the close; entering the row or the submenu again cancels it.
 */
export function useHoverSubmenu<T extends string>() {
  const [open, setOpen] = useState<T | null>(null);
  const timer = useRef<number | null>(null);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  const show = (id: T) => {
    cancel();
    setOpen(id);
  };
  const hide = () => {
    cancel();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setOpen(null);
    }, CLOSE_DELAY);
  };
  const close = () => {
    cancel();
    setOpen(null);
  };
  return { open, show, hide, close };
}
