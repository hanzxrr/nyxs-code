import { useEffect } from "react";
import type { DesignScope } from "./scope";

/** Alt and Space, which count only while they're held. */
export function useHeldKeys({ gestureRef, setGhost, space, setSpace }: Pick<DesignScope, "gestureRef" | "setGhost" | "space" | "setSpace">) {
  // Alt pressed or let go during a move turns its label between Copy and Move, without waiting
  // for the pointer to move.
  useEffect(() => {
    const onAlt = (e: KeyboardEvent) => {
      const g = gestureRef.current;
      if (e.key !== "Alt" || g?.kind !== "move" || !g.started) return;
      e.preventDefault();
      g.alt = e.type === "keydown";
      const copy = g.alt;
      setGhost((gh) => (gh.tag ? { ...gh, tag: { ...gh.tag, copy } } : gh));
    };
    window.addEventListener("keydown", onAlt);
    window.addEventListener("keyup", onAlt);
    return () => {
      window.removeEventListener("keydown", onAlt);
      window.removeEventListener("keyup", onAlt);
    };
  }, [gestureRef, setGhost]);

  // Space is held only while it's down: its release can land anywhere (an artboard, another
  // window), so any key up or a lost focus lets it go.
  useEffect(() => {
    if (!space) return;
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") setSpace(false);
    };
    const away = () => setSpace(false);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", away);
    const timer = window.setInterval(() => {
      if (!document.hasFocus()) setSpace(false);
    }, 500);
    return () => {
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", away);
      clearInterval(timer);
    };
  }, [space, setSpace]);
}
