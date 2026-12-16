import { useSyncExternalStore } from "react";
import { busyChats, subscribeBusyChats } from "@/lib/busyChats";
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

/** Without the pointer, keys or wheel for this long and with no turn running, nobody is watching
 *  what only decorates, even with Nyxs in front. */
export const IDLE_MS = 60_000;
const INPUT_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "focus"] as const;

const awakeListeners = new Set<() => void>();
let idle = false;
let lastInput = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function setIdle(now: boolean): void {
  if (idle === now) return;
  idle = now;
  for (const l of [...awakeListeners]) l();
}

function armIdle(): void {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(checkIdle, Math.max(0, lastInput + IDLE_MS - performance.now()));
}

function checkIdle(): void {
  // A turn keeps it awake, and its end counts as activity (`activity` below re-arms it).
  if (busyChats().size) return;
  if (performance.now() - lastInput < IDLE_MS) return armIdle();
  setIdle(true);
}

/** Cheap, as it runs on every pointer move: only a wake-up does any work. */
function activity(): void {
  lastInput = performance.now();
  if (idle) {
    setIdle(false);
    armIdle();
  }
}

let offBusy: (() => void) | null = null;

function startIdleWatch(): void {
  for (const e of INPUT_EVENTS) window.addEventListener(e, activity, { capture: true, passive: true });
  offBusy = subscribeBusyChats(() => {
    activity();
    armIdle();
  });
  lastInput = performance.now();
  armIdle();
}

function stopIdleWatch(): void {
  for (const e of INPUT_EVENTS) window.removeEventListener(e, activity, { capture: true });
  offBusy?.();
  offBusy = null;
  clearTimeout(idleTimer);
  idle = false;
}

/** In front and in use: someone moved the pointer or typed in the last minute, or a turn runs. */
export const isWindowAwake = () => front && !idle;

/**
 * Calls `cb` each time Nyxs comes to the front or leaves it, and each time it falls idle or wakes,
 * until the answer is called; `cb` reads `isWindowAwake()`. For what only decorates (a theme's
 * scene, the mascot): with Nyxs in front but nobody using it, a shader at 30 fps (and the glass
 * blurred again over it every frame) costs as much as with someone watching.
 */
export function onWindowAwake(cb: () => void): () => void {
  if (!awakeListeners.size) startIdleWatch();
  awakeListeners.add(cb);
  const offFront = onWindowInFront(cb);
  return () => {
    offFront();
    awakeListeners.delete(cb);
    if (!awakeListeners.size) stopIdleWatch();
  };
}

/** `isWindowAwake` for a component, re-rendered when it changes. */
export const useWindowAwake = () => useSyncExternalStore(onWindowAwake, isWindowAwake);

const reduced = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const onReduced = (cb: () => void) => {
  reduced?.addEventListener("change", cb);
  return () => reduced?.removeEventListener("change", cb);
};

/** The system's own Reduce motion, which a theme's scene follows. */
export const useSystemReducedMotion = () => useSyncExternalStore(onReduced, () => reduced?.matches ?? false);
