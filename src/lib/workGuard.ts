import { useSyncExternalStore } from "react";

/** What would cut the turns in progress: closing the app, or the restart of an update. */
export type GuardKind = "quit" | "update";

export interface WorkGuardState {
  /** Sessions with a turn (or a compaction) in progress. */
  busy: number;
  /** The question on screen: go ahead now, wait for the turns, or don't. */
  asking: GuardKind | null;
  /** Chosen to wait: it goes ahead by itself once nothing is in progress. */
  waiting: GuardKind | null;
}

const INITIAL: WorkGuardState = { busy: 0, asking: null, waiting: null };
let state: WorkGuardState = INITIAL;
const listeners = new Set<() => void>();
const actions: Record<GuardKind, () => void> = { quit: () => {}, update: () => {} };

function patch(p: Partial<WorkGuardState>) {
  state = { ...state, ...p };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function run(kind: GuardKind) {
  try {
    actions[kind]();
  } catch (e) {
    console.warn(`the ${kind} after the turns ended failed`, e);
  }
}

/** How many sessions are working now; at none, what was waiting for them goes ahead. */
export function setBusyCount(n: number): void {
  if (n === state.busy) return;
  patch({ busy: n });
  if (n === 0 && state.waiting) {
    const kind = state.waiting;
    patch({ waiting: null });
    run(kind);
  }
}

export function isBusy(): boolean {
  return state.busy > 0;
}

/** Runs `go` now when no turn is in progress; otherwise asks first whether to go ahead, wait
 *  for the turns to end, or cancel. */
export function guardWork(kind: GuardKind, go: () => void): void {
  actions[kind] = go;
  if (!isBusy()) {
    run(kind);
    return;
  }
  patch({ asking: kind });
}

/** The answer to the question on screen. */
export function answerGuard(choice: "now" | "wait" | "cancel"): void {
  const kind = state.asking;
  if (!kind) return;
  patch({ asking: null });
  if (choice === "now") run(kind);
  else if (choice === "wait") patch({ waiting: kind });
}

/** Stops waiting: "Cancel" on the waiting card, or "now" to go ahead without waiting more. */
export function endWaiting(goNow: boolean): void {
  const kind = state.waiting;
  if (!kind) return;
  patch({ waiting: null });
  if (goNow) run(kind);
}

export function useWorkGuard(): WorkGuardState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Test hook: a clean slate between cases. */
export const __workGuardForTests = {
  get: () => state,
  reset: () => {
    state = INITIAL;
    actions.quit = () => {};
    actions.update = () => {};
  },
};
