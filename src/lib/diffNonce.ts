import { useSyncExternalStore } from "react";

/** Counts the times files were changed by the app (a tool's edit, a rewind), for what shows the
 *  folder's changes: the git bar and the Changes view read it and look again. It was a state of
 *  App: every edit drew the whole app again, its top bars included. */
let nonce = 0;
const listeners = new Set<() => void>();

export function bumpDiffNonce(): void {
  nonce += 1;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDiffNonce(): number {
  return useSyncExternalStore(subscribe, () => nonce);
}
