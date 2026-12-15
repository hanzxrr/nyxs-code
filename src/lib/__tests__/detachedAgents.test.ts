import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolSet } from "ai";
import { addAgentTools } from "@/tools/Agent/tool";
import type { ToolContext } from "@/tools/context";
import {
  detachAgents,
  onDetachedAgent,
  resetDetachedAgentsForTests,
  runningAgents,
  scheduleSteerDetach,
  setMessageWaitingProbe,
  STEER_DETACH_MS,
  stopDetachedAgents,
  type DetachedAgentEvent,
} from "@/lib/detachedAgents";
import { BackgroundWaker, backgroundNotice, type FinishedShell } from "@/lib/backgroundWake";
import { getTaskRegistry } from "@/lib/taskRegistrySingleton";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function agentTool(runSubagent: NonNullable<ToolContext["runSubagent"]>, sessionKey = "chat-1") {
  const tools: ToolSet = {};
  addAgentTools(tools, { runSubagent, subagentModels: [], extraAgents: [], sessionKey } as unknown as ToolContext);
  const exec = tools.Agent.execute!;
  return (input: { description: string; prompt: string }) =>
    exec(input, { toolCallId: "t1", messages: [] }) as Promise<string>;
}

afterEach(() => {
  resetDetachedAgentsForTests();
  getTaskRegistry().reset();
});

describe("Send now while sub-agents run", () => {
  it("returns the Agent call at once and lets the sub-agent finish in the background", async () => {
    const report = deferred<string>();
    let signal: AbortSignal | undefined;
    const call = agentTool(async (task) => {
      signal = task.signal;
      return report.promise;
    })({ description: "Search", prompt: "find it" });
    await Promise.resolve();
    expect(runningAgents("chat-1")).toBe(1);

    const events: DetachedAgentEvent[] = [];
    onDetachedAgent((e) => events.push(e));
    expect(detachAgents("chat-1")).toBe(1);
    const result = await call;
    expect(result).toMatch(/was NOT stopped/);
    expect(runningAgents("chat-1")).toBe(0);
    expect(signal?.aborted).toBe(false);
    expect(events).toEqual([expect.objectContaining({ kind: "started", chatId: "chat-1", title: "Search" })]);

    report.resolve("found it in a.ts");
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events[1]).toMatchObject({ kind: "finished", status: "completed", report: "found it in a.ts" });
    const task = getTaskRegistry().list()[0];
    expect(task).toMatchObject({ status: "done", output: "found it in a.ts" });
  });

  it("returns the report as before when nobody lets it go", async () => {
    const call = agentTool(async () => "done")({ description: "x", prompt: "y" });
    await expect(call).resolves.toBe("done");
    expect(runningAgents("chat-1")).toBe(0);
  });

  it("stops a let-go sub-agent when the user stops the chat, without waking it", async () => {
    let signal: AbortSignal | undefined;
    const call = agentTool(
      (task) =>
        new Promise<string>((_, reject) => {
          signal = task.signal;
          task.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    )({ description: "Long", prompt: "p" });
    await Promise.resolve();
    const events: DetachedAgentEvent[] = [];
    onDetachedAgent((e) => events.push(e));
    detachAgents("chat-1");
    await call;
    stopDetachedAgents("chat-1");
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events[1]).toMatchObject({ kind: "finished", status: "stopped" });
  });
});

describe("a message that waits on sub-agents without Send now", () => {
  it("lets them go after a moment while it still waits", async () => {
    vi.useFakeTimers();
    try {
      let waiting = true;
      setMessageWaitingProbe(() => waiting);
      const call = agentTool(() => new Promise<string>(() => {}))({ description: "Slow", prompt: "p" });
      await Promise.resolve();
      expect(runningAgents("chat-1")).toBe(1);
      vi.advanceTimersByTime(STEER_DETACH_MS);
      await expect(call).resolves.toMatch(/was NOT stopped/);
      expect(runningAgents("chat-1")).toBe(0);

      waiting = false;
      void agentTool(() => new Promise<string>(() => {}))({ description: "Other", prompt: "p" });
      await Promise.resolve();
      scheduleSteerDetach("chat-1");
      vi.advanceTimersByTime(STEER_DETACH_MS);
      expect(runningAgents("chat-1")).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("BackgroundWaker with let-go sub-agents", () => {
  it("wakes the idle chat with the sub-agent's report", () => {
    const woke: FinishedShell[][] = [];
    const waker = new BackgroundWaker({ isTurnRunning: () => false, readTail: async () => "", wake: (_, s) => woke.push(s) });
    waker.agentStarted("chat-1", "task_1", "Search");
    expect(waker.running("chat-1")).toEqual([]);
    waker.agentFinished("task_1", "completed", "the report");
    expect(woke).toHaveLength(1);
    const notice = backgroundNotice(woke[0]);
    expect(notice).toContain("<task-id>task_1</task-id>");
    expect(notice).toContain("the report");
    expect(notice).toMatch(/A sub-agent that kept working in the background has finished/);
  });

  it("waits for the running turn to end before waking", () => {
    let running = true;
    const wake = vi.fn();
    const waker = new BackgroundWaker({ isTurnRunning: () => running, readTail: async () => "", wake });
    waker.agentStarted("chat-1", "task_1", "Search");
    waker.agentFinished("task_1", "completed", "r");
    expect(wake).not.toHaveBeenCalled();
    running = false;
    waker.turnEnded("chat-1");
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it("doesn't wake for a sub-agent the user stopped", () => {
    const wake = vi.fn();
    const waker = new BackgroundWaker({ isTurnRunning: () => false, readTail: async () => "", wake });
    waker.agentStarted("chat-1", "task_1", "Search");
    waker.agentFinished("task_1", "stopped", "");
    waker.turnEnded("chat-1");
    expect(wake).not.toHaveBeenCalled();
  });
});
