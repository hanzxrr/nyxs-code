// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ScheduledTask } from "@/lib/scheduledTasks";
import { currentFileNotice, dismissFileNotice } from "@/lib/fileNotices";
import { setRoutineModels, startScheduler } from "@/lib/scheduler";
import type { Settings } from "@/lib/settings";
import { routineModels, useRoutineRuns } from "@/lib/useRoutineRuns";

const paused = vi.hoisted(() => ({ folder: "" }));
vi.mock("@/lib/scheduler", () => ({ startScheduler: vi.fn(() => () => {}), setRoutineModels: vi.fn() }));
vi.mock("@/lib/projects/projectPause", () => ({ routinePaused: (f?: string) => !!f && f === paused.folder }));

const task = (id: string, workspace?: string): ScheduledTask => ({ id, name: id, prompt: "p", cron: "0 9 * * *", enabled: true, createdAt: 0, workspace });

/** Two providers with a model each; the second one has no key. */
const settings = {
  custom: { apiKey: "k", models: [{ id: "custom:a", provider: "custom" }] },
  openai: { apiKey: "", models: [{ id: "openai:b", provider: "openai" }] },
} as unknown as Settings;
const MODELS = { models: [{ id: "custom:a" }, { id: "openai:b" }], selectedModel: "custom:a", settings };

/** The app: opening a folder makes it the open one a moment later, as React state does. */
function mount(opens: (path: string) => boolean | Promise<boolean> = () => true) {
  const started: string[] = [];
  let folder = "E:/here";
  const start = (t: ScheduledTask) => void started.push(`${t.id} in ${folder}`);
  const openFolder = async (path: string) => {
    if (!(await opens(path))) return false;
    setTimeout(() => {
      folder = path;
      hook.rerender({ ready: true, workspace: folder });
    }, 50);
    return true;
  };
  const hook = renderHook((p: { ready: boolean; workspace: string }) => useRoutineRuns({ ...MODELS, ...p, start, openFolder }), {
    initialProps: { ready: true, workspace: folder },
  });
  return { started, run: (t: ScheduledTask) => void hook.result.current(t), hook };
}

beforeEach(() => {
  vi.useFakeTimers();
  paused.folder = "";
  vi.mocked(startScheduler).mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  dismissFileNotice();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** In steps: what a state change sets off runs once each one ends. */
const pass = async (ms: number) => {
  for (let i = 0; i < 20; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(ms / 20)));
};

describe("useRoutineRuns", () => {
  it("runs each task of the same minute in its own folder", async () => {
    const app = mount();
    app.run(task("a", "E:/one"));
    app.run(task("b", "E:/two"));
    app.run(task("c"));
    await pass(1000);
    expect(app.started).toEqual(["c in E:/here", "a in E:/one", "b in E:/two"]);
  });

  it("goes on with the next one when a folder can't be opened, and says which didn't run", async () => {
    const app = mount((path) => {
      if (path === "E:/broken") throw new Error("no");
      return path !== "E:/gone";
    });
    app.run(task("a", "E:/gone"));
    app.run(task("b", "E:/two"));
    app.run(task("c", "E:/broken"));
    app.run(task("a", "E:/gone"));
    await pass(1000);
    expect(app.started).toEqual(["b in E:/two"]);
    expect(currentFileNotice()).toEqual({
      kind: "routineNotRun",
      tasks: [{ name: "a", folder: "E:/gone" }, { name: "c", folder: "E:/broken" }],
    });
  });

  it("doesn't wait forever for a folder that never becomes the open one", async () => {
    const app = mount((path) => path !== "E:/stuck" || new Promise(() => {}));
    app.run(task("now"));
    app.run(task("a", "E:/stuck"));
    await pass(60_000);
    // Waiting for the user to trust it: the tasks of the open folder still run.
    app.run(task("later", "E:/here"));
    await pass(10);
    expect(app.started).toEqual(["now in E:/here", "later in E:/here"]);
  });

  it("leaves out a paused project's tasks", async () => {
    paused.folder = "E:/paused";
    const app = mount();
    app.run(task("a", "E:/paused"));
    await pass(1000);
    expect(app.started).toEqual([]);
    expect(currentFileNotice()).toBeNull();
  });

  it("says which models a task can run on here, and again when that changes", async () => {
    expect(routineModels(MODELS.models, "custom:a", settings)).toEqual({ offered: { "custom:a": true, "openai:b": false }, selected: true });
    expect(routineModels(MODELS.models, "openai:b", settings).selected).toBe(false);
    expect(routineModels([], "", settings)).toEqual({ offered: {}, selected: false });

    vi.mocked(setRoutineModels).mockClear();
    const start = () => {};
    const openFolder = async () => true;
    const none = { models: [] as { id: string }[], selectedModel: "", settings };
    const hook = renderHook((p: typeof none) => useRoutineRuns({ ...p, ready: true, workspace: null, start, openFolder }), { initialProps: none });
    hook.rerender(none);
    hook.rerender(MODELS);
    expect(vi.mocked(setRoutineModels).mock.calls.map(([m]) => m.selected)).toEqual([false, true]);
  });

  it("starts nothing until the saved chats are loaded", async () => {
    const start = () => {};
    const openFolder = async () => true;
    const hook = renderHook((p: { ready: boolean }) => useRoutineRuns({ ...MODELS, ...p, workspace: null, start, openFolder }), { initialProps: { ready: false } });
    await pass(60_000);
    expect(startScheduler).not.toHaveBeenCalled();
    hook.rerender({ ready: true });
    await pass(10_000);
    expect(startScheduler).toHaveBeenCalledTimes(1);
  });
});
