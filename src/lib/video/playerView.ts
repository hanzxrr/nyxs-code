import { useSyncExternalStore } from "react";

/** Whether the player is the full screen, as the transport's button, F and the agent set it. */
let fullscreen = false;
const listeners = new Set<() => void>();

export function isPlayerFullscreen(): boolean {
  return fullscreen;
}

export function setPlayerFullscreen(on: boolean): void {
  if (on === fullscreen) return;
  fullscreen = on;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlayerFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isPlayerFullscreen, () => false);
}