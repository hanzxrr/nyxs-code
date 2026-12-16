import { useSyncExternalStore } from "react";
import { isWindowAwake, onWindowAwake } from "@/lib/windowInFront";

const TICK_MS = 30_000;

let current = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
let offAwake: (() => void) | null = null;
const listeners = new Set<() => void>();

function tick(): void {
  current = Date.now();
  for (const l of listeners) l();
}

/** Its readers are in App (the sidebar's states, the projects' directory): a tick renders the whole
 *  app again, so with nobody using the window it waits, and the clock catches up on waking. */
function tickWhileAwake(): void {
  if (isWindowAwake()) tick();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    current = Date.now();
    timer = setInterval(tickWhileAwake, TICK_MS);
    offAwake = onWindowAwake(() => {
      if (isWindowAwake() && Date.now() - current >= TICK_MS) tick();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
      offAwake?.();
      offAwake = null;
    }
  };
}

const still = () => () => {};

function snapshot(): number {
  return current;
}

/** The time, moving every 30 s while someone uses the window. With `enabled` false it doesn't
 *  tick at all (a feature that's off doesn't render its reader again). */
export function useNow(enabled = true): number {
  return useSyncExternalStore(enabled ? subscribe : still, snapshot, snapshot);
}
