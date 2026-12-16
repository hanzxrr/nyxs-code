import { useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";

/**
 * Whether Nyxs is the window the user is working in, for what only decorates and can rest
 * meanwhile. The page losing the focus isn't enough: the built-in browser takes it and Nyxs is
 * still in front, and from there to another app the page hears nothing. So while the page hasn't
 * got the focus, Rust is asked every two seconds, and only while someone is listening.
 */

const ASK_EVERY_MS = 2000;
/** Going from the page to the built-in browser, neither has the focus for an instant. */
const SETTLE_MS = 150;

const listeners = new Set<() => void>();
let front = true;
let timer: ReturnType<typeof setTimeout> | undefined;

function set(now: boolean): void {
  if (front === now) return;
  front = now;
  for (const l of [...listeners]) l();
}

function look(): void {
  clearTimeout(timer);
  if (document.hidden) return set(false);
  if (document.hasFocus()) return set(true);
  timer = setTimeout(async () => {
    const answer = await invoke<boolean | null>("window_in_front").catch(() => null);
    if (!listeners.size || document.hidden || document.hasFocus()) return;
    // With no answer it goes on as before: a scene at rest for no reason looks broken.
    if (typeof answer === "boolean") set(answer);
    timer = setTimeout(look, ASK_EVERY_MS);
  }, SETTLE_MS);
}

export const isWindowInFront = () => front;

/** The page is shown and has the focus: someone is using Nyxs right now. Polls that only keep
 *  what's on screen fresh (and run git, gh or a CLI for it) wait for this, and catch up on the
 *  window's `focus`. Stricter than `isWindowInFront`, but needs no listener. */
export const pageInUse = (): boolean =>
  typeof document === "undefined" || (document.visibilityState === "visible" && document.hasFocus());

/** Calls `cb` each time Nyxs comes to the front or leaves it, until the answer is called. */
export function onWindowInFront(cb: () => void): () => void {
  if (!listeners.size) {
    window.addEventListener("focus", look);
    window.addEventListener("blur", look);
    document.addEventListener("visibilitychange", look);
    look();
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (listeners.size) return;
    clearTimeout(timer);
    window.removeEventListener("focus", look);
    window.removeEventListener("blur", look);
    document.removeEventListener("visibilitychange", look);
    front = true;
  };
}

const reduced = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const onReduced = (cb: () => void) => {
  reduced?.addEventListener("change", cb);
  return () => reduced?.removeEventListener("change", cb);
};

/** The system's own Reduce motion, which a theme's scene follows. */
export const useSystemReducedMotion = () => useSyncExternalStore(onReduced, () => reduced?.matches ?? false);
