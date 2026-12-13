// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduledTask } from "@/lib/scheduledTasks";

type Run = { runId: string; task: ScheduledTask; at: number };
const clock = {
  /** What each `routines_take` answers; nothing once they run out. */
  takes: [] as ({ run: Run[]; missed: Run[] } | Error)[],
  answers: [] as Run[],
  calls: [] as { cmd: string; args: Record<string, unknown> }[],
  due: null as (() => void) | null,
};

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= globalThis;
  (globalThis as unknown as { window: Record<string, unknown> }).window.__TAURI_INTERNALS__ = {};
});
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, fn: () => void) => {
    if (event === "routines:due") clock.due = fn;
    return () => {
      clock.due = null;
    };
  },
}));
vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    clock.calls.push({ cmd, args });
    if (cmd === "routines_answer") return clock.answers;
    if (cmd !== "routines_take") return undefined;
    const next = clock.takes.shift() ?? { run: [], missed: [] };
    if (next instanceof Error) throw next;
    return next;
  },
}));

const { startScheduler, answerMissedRuns, missedRuns, setRoutineModels, __schedulerForTests } = await import("@/lib/scheduler");

const run = (id: string): Run => ({
  runId: `${id}@1`,
  at: 1,
  task: { id, name: id, prompt: "hola", cron: "0 9 * * *", enabled: true, createdAt: 0 },
});
const started = () => clock.calls.filter((c) => c.cmd === "routines_started").map((c) => c.args.runIds);
const settle = () => new Promise((r) => setTimeout(r, 0));

let stop = () => {};
beforeEach(() => {
  __schedulerForTests.reset();
  Object.assign(clock, { takes: [], answers: [], calls: [], due: null });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe("the scheduled tasks in the window", () => {
  it("asks for what came due before it loaded, and again each time the clock says so", async () => {
    const fire = vi.fn();
    clock.takes = [{ run: [run("a")], missed: [] }, { run: [run("b")], missed: [] }];
    stop = startScheduler(fire);
    await settle();
    expect(fire.mock.calls.map(([t]) => t.id)).toEqual(["a"]);
    clock.due!();
    await settle();
    expect(fire.mock.calls.map(([t]) => t.id)).toEqual(["a", "b"]);
    expect(started()).toEqual([["a@1"], ["b@1"]]);
    const pages = clock.calls.filter((c) => c.cmd === "routines_take").map((c) => c.args.page);
    expect(pages[0]).toBeTruthy();
    expect(new Set(pages).size).toBe(1);
  });

  it("says a run started only once it did, and one waiting doesn't hold the others", async () => {
    let open = () => {};
    const fire = vi.fn((t: ScheduledTask) => (t.id === "a" ? new Promise<void>((r) => (open = r)) : undefined));
    clock.takes = [{ run: [run("a"), run("b")], missed: [] }, { run: [run("c")], missed: [] }];
    stop = startScheduler(fire);
    await settle();
    clock.due!();
    await settle();
    expect(started()).toEqual([["b@1"], ["c@1"]]);
    open();
    await settle();
    expect(started()).toContainEqual(["a@1"]);
  });

  it("goes on after a run that fails, or a take that does", async () => {
    const fire = vi.fn(() => {
      throw new Error("no");
    });
    clock.takes = [new Error("locked"), { run: [run("a"), run("b")], missed: [] }];
    stop = startScheduler(fire);
    await settle();
    clock.due!();
    await settle();
    expect(fire).toHaveBeenCalledTimes(2);
    expect(started()).toEqual([["a@1"], ["b@1"]]);
  });

  it("starts the missed runs the backend still has when the user says yes", async () => {
    const fire = vi.fn();
    clock.takes = [{ run: [], missed: [run("a"), run("b")] }];
    // Another window answered for `a` first.
    clock.answers = [run("b")];
    stop = startScheduler(fire);
    await settle();
    expect(missedRuns().map((m) => m.task.id)).toEqual(["a", "b"]);
    await answerMissedRuns(true);
    await settle();
    expect(clock.calls.find((c) => c.cmd === "routines_answer")?.args).toMatchObject({ runIds: ["a@1", "b@1"], run: true });
    expect(fire.mock.calls.map(([t]) => t.id)).toEqual(["b"]);
    expect(missedRuns()).toEqual([]);
  });

  it("asks again, with no restart, when a model is set up", async () => {
    const fire = vi.fn();
    stop = startScheduler(fire);
    await settle();
    // One missed long ago, waiting for a model: the clock doesn't announce it again.
    clock.takes = [{ run: [run("a")], missed: [run("b")] }];
    setRoutineModels({ offered: { m1: true }, selected: true });
    await settle();
    const takes = clock.calls.filter((c) => c.cmd === "routines_take").map((c) => c.args.models);
    expect(takes).toEqual([{ offered: {}, selected: false }, { offered: { m1: true }, selected: true }]);
    expect(fire.mock.calls.map(([t]) => t.id)).toEqual(["a"]);
    expect(missedRuns().map((m) => m.task.id)).toEqual(["b"]);
    stop();
    setRoutineModels({ offered: {}, selected: false });
    await settle();
    expect(clock.calls.filter((c) => c.cmd === "routines_take")).toHaveLength(2);
  });

  it("stops listening when the app goes", async () => {
    const fire = vi.fn();
    stop = startScheduler(fire);
    await settle();
    stop();
    await settle();
    expect(clock.due).toBeNull();
  });
});
