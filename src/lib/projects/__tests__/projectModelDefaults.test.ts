import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeThreadIds,
  coordinatorStartModel,
  globalProjectModels,
  resetActiveThreadsToDefault,
  threadDefaultEffort,
  threadDefaultModel,
  threadModelCandidates,
} from "../projectModelDefaults";
import { setProjectHost, type ProjectHost } from "../projectHost";
import type { ProjectEntry, ThreadEntry } from "../projectDirectory";
import type { Project } from "../types";

const project = (defaults: Partial<Project["defaults"]> = {}) => ({ defaults: { where: "local" as const, ...defaults } });

afterEach(() => setProjectHost(null));

describe("globalProjectModels", () => {
  it("reads settings.json's projects block and ignores what isn't valid", () => {
    expect(globalProjectModels({})).toEqual({});
    expect(globalProjectModels({ projects: { coordinatorModel: "a:opus", threadModel: " a:sonnet ", threadEffort: "high" } })).toEqual({
      coordinatorModel: "a:opus",
      threadModel: "a:sonnet",
      threadEffort: "high",
    });
    expect(globalProjectModels({ projects: { threadModel: "", threadEffort: "huge", coordinatorModel: 3 } })).toEqual({});
  });
});

describe("a new project's coordinator", () => {
  const known = (id: string) => id !== "gone:model";
  it("starts on the model chosen in the dialog, else the global default, else the app's", () => {
    expect(coordinatorStartModel("a:haiku", "a:app", known, { coordinatorModel: "a:opus" })).toBe("a:haiku");
    expect(coordinatorStartModel(undefined, "a:app", known, { coordinatorModel: "a:opus" })).toBe("a:opus");
    expect(coordinatorStartModel(undefined, "a:app", known, {})).toBe("a:app");
  });
  it("skips a global default that isn't offered any more", () => {
    expect(coordinatorStartModel(undefined, "a:app", known, { coordinatorModel: "gone:model" })).toBe("a:app");
  });
});

describe("a thread's default model and effort", () => {
  it("takes the project's, else the global default, else the coordinator's, else the app's", () => {
    const global = { threadModel: "a:sonnet", threadEffort: "low" as const };
    expect(threadDefaultModel(project({ model: "a:opus" }), "a:coord", "a:app", global)).toBe("a:opus");
    expect(threadDefaultModel(project(), "a:coord", "a:app", global)).toBe("a:sonnet");
    expect(threadDefaultModel(project(), "a:coord", "a:app", {})).toBe("a:coord");
    expect(threadDefaultModel(undefined, undefined, "a:app", {})).toBe("a:app");
    expect(threadDefaultEffort(project({ effort: "max" }), global)).toBe("max");
    expect(threadDefaultEffort(project(), global)).toBe("low");
    expect(threadDefaultEffort(project(), {})).toBeUndefined();
  });
  it("tries the project's model, then the global one, without repeating", () => {
    expect(threadModelCandidates(project({ model: "a:opus" }), { threadModel: "a:sonnet" })).toEqual(["a:opus", "a:sonnet"]);
    expect(threadModelCandidates(project({ model: "a:opus" }), { threadModel: "a:opus" })).toEqual(["a:opus"]);
    expect(threadModelCandidates(project(), {})).toEqual([]);
  });
});

const thread = (id: string): ThreadEntry => ({ id, projectId: "p", title: id, threadTitle: id, group: "inProgress" as ThreadEntry["group"], updatedAt: 0, replies: 0, streaming: false, blocked: false });
const entry = (id: string, threads: string[]): ProjectEntry => ({
  project: { id, name: id, createdAt: 0, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: `${id}-c`, memoryPath: "" },
  threads: threads.map(thread),
  coordinator: { streaming: false, blocked: false },
  dot: null,
});

describe("resetting the active threads", () => {
  const entries = [entry("p1", ["t1", "t2"]), entry("p2", []), entry("p3", ["t3"])];

  it("lists the threads of every project", () => {
    expect(activeThreadIds(entries)).toEqual(["t1", "t2", "t3"]);
  });

  it("hands every active thread to the app and returns how many it changed", async () => {
    const resetThreadModels = vi.fn(async (ids: string[]) => ids.length);
    setProjectHost({ resetThreadModels } as unknown as ProjectHost);
    await expect(resetActiveThreadsToDefault(entries)).resolves.toBe(3);
    expect(resetThreadModels).toHaveBeenCalledWith(["t1", "t2", "t3"]);
  });

  it("does nothing without threads or without the app's side", async () => {
    const resetThreadModels = vi.fn(async (ids: string[]) => ids.length);
    setProjectHost({ resetThreadModels } as unknown as ProjectHost);
    await expect(resetActiveThreadsToDefault([entry("p2", [])])).resolves.toBe(0);
    expect(resetThreadModels).not.toHaveBeenCalled();
    setProjectHost(null);
    await expect(resetActiveThreadsToDefault(entries)).resolves.toBe(0);
  });
});
