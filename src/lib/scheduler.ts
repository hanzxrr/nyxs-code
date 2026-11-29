import { useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import {
  loadRoutines,
  saveRoutines,
  dueTasks,
  computeNextRun,
  overdueTasks,
  soonestRun,
  type ScheduledTask,
} from "./scheduledTasks";

export type FireTask = (task: ScheduledTask) => void | Promise<void>;

export interface Scheduler {
  start(): void;
  stop(): void;
  tickNow(): Promise<void>;
}

const DEFAULT_TICK_MS = 30_000;

/** A run whose time went by with the app closed or the PC asleep, waiting for the user to say
 *  whether it runs now (the "ask" policy). `at`: when it should have run. */
export interface MissedRun {
  task: ScheduledTask;
  at: number;
}

let missed: MissedRun[] = [];
const missedListeners = new Set<() => void>();
let fireMissed: FireTask = () => {};

function setMissed(next: MissedRun[]) {
  missed = next;
  for (const l of missedListeners) l();
}

/** The missed runs waiting for an answer (MissedRoutines shows them). */
export function useMissedRuns(): MissedRun[] {
  return useSyncExternalStore(
    (l) => {
      missedListeners.add(l);
      return () => {
        missedListeners.delete(l);
      };
    },
    () => missed,
    () => missed,
  );
}

/** Runs the missed runs waiting for an answer, or lets them go (`run: false`). */
export async function answerMissedRuns(run: boolean): Promise<void> {
  const runs = missed;
  setMissed([]);
  if (!run) return;
  for (const { task } of runs) {
    try {
      await fireMissed(task);
    } catch {
      // As in the tick: one failing must not keep the others from running.
    }
  }
}

/** The PC wake last asked of the backend, so a tick only calls it on a change. */
let wakeSent: number | null = null;

function syncWake(at: number | null) {
  if (at === wakeSent) return;
  wakeSent = at;
  void invoke("routine_wake_at", { atMs: at }).catch(() => {
    wakeSent = null;
  });
}

export function createScheduler(fire: FireTask, tickMs = DEFAULT_TICK_MS): Scheduler {
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;
  fireMissed = fire;

  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const data = await loadRoutines();
      const now = new Date();
      const due = dueTasks(data.tasks, now);
      const dueIds = new Set(due.map((t) => t.id));
      // A run whose minute went by without a tick (the app closed, the PC asleep, a busy
      // window) used to be skipped for good: a few minutes late it still runs; later than that
      // it goes by the user's choice.
      const overdue = overdueTasks(data.tasks, now);
      const late = overdue.late.filter((t) => !dueIds.has(t.id));
      const gone = overdue.missed.filter((t) => !dueIds.has(t.id));
      const policy = data.missedRuns ?? "ask";
      const toRun = [...due, ...late, ...(policy === "run" ? gone : [])];
      for (const task of toRun) {
        try {
          await fire(task);
        } catch {
          // A failing task must not stop the loop or block the others.
        }
        task.lastRunAt = now.getTime();
      }
      if (policy === "ask" && gone.length) {
        const queued = new Set(missed.map((m) => m.task.id));
        setMissed([...missed, ...gone.filter((t) => !queued.has(t.id)).map((task) => ({ task, at: task.nextRunAt! }))]);
      }
      const changed = [...toRun, ...gone];
      for (const task of changed) task.nextRunAt = computeNextRun(task, now) ?? undefined;
      if (changed.length) await saveRoutines(data);
      syncWake(data.wakeToRun ? soonestRun(data.tasks) : null);
    } catch {
      // Best-effort: a load/save failure just means we retry next tick.
    } finally {
      running = false;
    }
  };

  return {
    start() {
      if (!timer) timer = setInterval(() => void tick(), tickMs);
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    tickNow: tick,
  };
}

/** Test hook: a clean slate between cases. */
export const __schedulerForTests = {
  reset: () => {
    missed = [];
    wakeSent = null;
    fireMissed = () => {};
  },
};
