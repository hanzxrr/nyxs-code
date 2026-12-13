import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@/lib/ipc";
import type { ScheduledTask } from "./scheduledTasks";

// The scheduled tasks' clock runs in the backend (routines.rs), which decides what is due and gives
// each run out once, also with several windows or after a reload. Here the window starts them.

/** Starts a task's run. Resolves once it has started (its turn goes on after that). */
export type FireTask = (task: ScheduledTask) => void | Promise<void>;

interface Run {
  runId: string;
  task: ScheduledTask;
  at: number;
}

/** What this window can run a task on: the backend only gives it the tasks that can start here, and
 *  the rest wait for another Nyxs, or for a model. */
export interface RoutineModels {
  /** The models on offer, and whether each can be used. */
  offered: Record<string, boolean>;
  /** Whether the selected one can: a task without a model of its own, or whose model is no longer
   *  on offer, runs on it. */
  selected: boolean;
}

/** A run whose time went by with the app closed or the PC asleep, waiting for the user to say
 *  whether it runs now (the "ask" policy). `at`: when it should have run. */
export type MissedRun = Run;

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
/** This page: the runs given to an earlier one that went before starting them are given out again. */
const PAGE = String(performance.timeOrigin);

let missed: MissedRun[] = [];
const missedListeners = new Set<() => void>();
let fire: FireTask = () => {};
let models: RoutineModels = { offered: {}, selected: false };
/** Asks the backend what there is to run; nothing until the scheduler starts. */
let askNow = () => {};

/** The models changed (one was set up, a key was removed): what was waiting for one is asked for
 *  again. */
export function setRoutineModels(next: RoutineModels): void {
  models = next;
  askNow();
}

function setMissed(next: MissedRun[]) {
  if (next.length === missed.length && next.every((m, i) => m.runId === missed[i].runId)) return;
  missed = next;
  for (const l of missedListeners) l();
}

export const missedRuns = (): MissedRun[] => missed;

/** The missed runs waiting for an answer (MissedRoutines shows them). */
export function useMissedRuns(): MissedRun[] {
  return useSyncExternalStore(
    (l) => {
      missedListeners.add(l);
      return () => {
        missedListeners.delete(l);
      };
    },
    missedRuns,
    missedRuns,
  );
}

/** Starts a run and then tells the backend, which keeps it until it hears: a page that goes before
 *  starting it doesn't lose it. One that fails is told too, or it would come back forever. */
async function start({ runId, task }: Run): Promise<void> {
  try {
    await fire(task);
  } catch (e) {
    console.warn(`[routines] couldn't start "${task.name}":`, e);
  }
  await invoke("routines_started", { runIds: [runId] }).catch((e: unknown) =>
    console.warn("[routines] couldn't note a run as started:", e),
  );
}

/** Runs the missed runs waiting for an answer, or lets them go (`run: false`). */
export async function answerMissedRuns(run: boolean): Promise<void> {
  const runIds = missed.map((m) => m.runId);
  setMissed([]);
  if (!runIds.length) return;
  try {
    // Only the ones another window hasn't answered for.
    const toRun = await invoke<Run[]>("routines_answer", { runIds, run, page: PAGE, models });
    for (const r of toRun) void start(r);
  } catch (e) {
    // They stay in the backend, which brings them back the next time it's asked.
    console.warn("[routines] couldn't answer the missed runs:", e);
  }
}

/** Starts each task when its time comes. Returns what stops it. */
export function startScheduler(fireTask: FireTask): () => void {
  fire = fireTask;
  if (!isTauri) return () => {};
  let alive = true;
  let asking = false;
  let again = false;
  const ask = async () => {
    if (asking) {
      again = true;
      return;
    }
    asking = true;
    do {
      again = false;
      try {
        const taken = await invoke<{ run: Run[]; missed: MissedRun[] }>("routines_take", { page: PAGE, models });
        setMissed(taken.missed);
        // Not awaited: one waiting for its folder to be trusted must not hold the others.
        for (const r of taken.run) void start(r);
      } catch (e) {
        // The clock says so again in a few seconds while something is due.
        console.warn("[routines] couldn't read the scheduled tasks:", e);
      }
    } while (again && alive);
    asking = false;
  };
  const off = listen("routines:due", () => void ask());
  // What came due before this page was listening, and the missed runs still to be answered.
  void off.then(() => {
    if (!alive) return;
    askNow = () => void ask();
    askNow();
  });
  return () => {
    alive = false;
    askNow = () => {};
    void off.then((fn) => fn());
  };
}

/** Test hook: a clean slate between cases. */
export const __schedulerForTests = {
  reset: () => {
    missed = [];
    fire = () => {};
    models = { offered: {}, selected: false };
    askNow = () => {};
  },
};
