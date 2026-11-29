import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoutinesData, ScheduledTask } from "@/lib/scheduledTasks";

const disk = { data: { teams: [], tasks: [] } as RoutinesData, saves: 0, wakes: [] as (number | null)[] };

vi.mock("@/lib/scheduledTasks", async (orig) => ({
  ...(await orig<typeof import("@/lib/scheduledTasks")>()),
  loadRoutines: async () => disk.data,
  saveRoutines: async () => {
    disk.saves += 1;
  },
}));
vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: { atMs: number | null }) => {
    if (cmd === "routine_wake_at") disk.wakes.push(args.atMs);
  },
}));

const { createScheduler, answerMissedRuns, __schedulerForTests } = await import("@/lib/scheduler");
const { overdueTasks } = await import("@/lib/scheduledTasks");

const MIN = 60_000;
/** A task due daily at 9:00, last meant to run at `nextRunAt`. */
const task = (id: string, nextRunAt: number, extra: Partial<ScheduledTask> = {}): ScheduledTask => ({
  id,
  name: id,
  prompt: "hola",
  cron: "0 9 * * *",
  enabled: true,
  createdAt: 0,
  nextRunAt,
  ...extra,
});

beforeEach(() => {
  __schedulerForTests.reset();
  disk.saves = 0;
  disk.wakes = [];
  vi.useRealTimers();
});

describe("overdueTasks", () => {
  it("splits runs a little late from runs missed, and skips paused or already run ones", () => {
    const now = new Date(2026, 10, 30, 9, 5);
    const nine = new Date(2026, 10, 30, 9, 0).getTime();
    const yesterday = nine - 24 * 60 * MIN;
    const { late, missed } = overdueTasks(
      [
        task("late", nine),
        task("missed", yesterday),
        task("paused", yesterday, { enabled: false }),
        task("ran", yesterday, { lastRunAt: yesterday + 1000 }),
        task("future", nine + 24 * 60 * MIN),
      ],
      now,
    );
    expect(late.map((t) => t.id)).toEqual(["late"]);
    expect(missed.map((t) => t.id)).toEqual(["missed"]);
  });
});

describe("scheduler", () => {
  it("runs a run a few minutes late at once", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 30, 9, 4) });
    disk.data = { teams: [], tasks: [task("a", new Date(2026, 10, 30, 9, 0).getTime())] };
    const fire = vi.fn();
    await createScheduler(fire).tickNow();
    expect(fire).toHaveBeenCalledOnce();
    expect(disk.data.tasks[0].nextRunAt).toBe(new Date(2026, 11, 1, 9, 0).getTime());
  });

  it("asks about a run missed long ago, once, and runs it when told", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 30, 14, 0) });
    disk.data = { teams: [], tasks: [task("a", new Date(2026, 10, 30, 9, 0).getTime())] };
    const fire = vi.fn();
    const s = createScheduler(fire);
    await s.tickNow();
    await s.tickNow();
    expect(fire).not.toHaveBeenCalled();
    expect(disk.data.tasks[0].nextRunAt).toBe(new Date(2026, 11, 1, 9, 0).getTime());
    await answerMissedRuns(true);
    expect(fire).toHaveBeenCalledOnce();
  });

  it("runs or skips missed runs by the user's choice", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 30, 14, 0) });
    const fire = vi.fn();
    disk.data = { teams: [], missedRuns: "run", tasks: [task("a", new Date(2026, 10, 30, 9, 0).getTime())] };
    await createScheduler(fire).tickNow();
    expect(fire).toHaveBeenCalledOnce();
    disk.data = { teams: [], missedRuns: "skip", tasks: [task("b", new Date(2026, 10, 30, 9, 0).getTime())] };
    await createScheduler(fire).tickNow();
    await answerMissedRuns(true);
    expect(fire).toHaveBeenCalledOnce();
    expect(disk.data.tasks[0].nextRunAt).toBe(new Date(2026, 11, 1, 9, 0).getTime());
  });

  it("sets the PC's wake for the soonest run only when asked to", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 30, 8, 0) });
    const nine = new Date(2026, 10, 30, 9, 0).getTime();
    disk.data = { teams: [], tasks: [task("a", nine), task("b", nine + MIN * 30)] };
    const s = createScheduler(vi.fn());
    await s.tickNow();
    expect(disk.wakes).toEqual([]);
    disk.data = { ...disk.data, wakeToRun: true };
    await s.tickNow();
    await s.tickNow();
    disk.data = { ...disk.data, wakeToRun: false };
    await s.tickNow();
    expect(disk.wakes).toEqual([nine, null]);
  });
});
