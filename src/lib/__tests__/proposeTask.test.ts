import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/projects/projectDirectory", () => ({ projectRoleOf: (id: string) => (id === "thread" ? { role: "thread" } : null) }));

const { pendingTasksNote, proposalOf, proposeTaskToolsFor, PROPOSE_TASK_TOOL, RESOLVE_TASK_TOOL } = await import("@/lib/proposeTask");
const { findProposal, setPendingTaskStatus } = await import("@/lib/pendingTasks");
const { setSessionBridge } = await import("@/lib/sessionBridge");
const { sessionToolsFor } = await import("@/lib/sessionTools");

describe("ProposeTask", () => {
  it("needs a title and a message", () => {
    expect(proposalOf({ title: "  Fix   the parser ", message: " Do it " })).toEqual({ title: "Fix the parser", message: "Do it" });
    expect(proposalOf({ title: "x" })).toBeNull();
  });

  it("adds the task to its session's folder, pending", async () => {
    setSessionBridge({ workspaceOf: (id: string) => (id === "s1" ? "E:/ws" : null) } as never);
    const text = await PROPOSE_TASK_TOOL.run({ title: "Add a test", message: "Cover the parser" }, { chat: "s1" });
    expect(text).toContain("Add a test");
    expect(findProposal("s1", "add a test")).toMatchObject({ workspace: "E:/ws", task: { status: "pending", message: "Cover the parser" } });
    await expect(PROPOSE_TASK_TOOL.run({ title: "x", message: "y" }, { chat: "other" })).rejects.toThrow();
    setSessionBridge(null);
  });

  it("is taken off the list by the agent that found it solved, by id or title", async () => {
    setSessionBridge({ workspaceOf: (id: string) => (id === "thread" || id === "s2" || id === "s3" ? "E:/solved" : null) } as never);
    expect(await pendingTasksNote("s2")).toBe("");
    for (const title of ["First", "Second", "Third"]) await PROPOSE_TASK_TOOL.run({ title, message: "Do it" }, { chat: "s2" });
    const second = findProposal("s2", "Second")!.task;
    const note = await pendingTasksNote("s3");
    expect(note).toContain(`${second.id}: Second`);
    expect(note).toContain("resolve_task");
    expect(await pendingTasksNote("thread")).toBe("");
    await RESOLVE_TASK_TOOL.run({ task: second.id }, { chat: "s3" });
    await RESOLVE_TASK_TOOL.run({ task: "first" }, { chat: "s3" });
    expect(findProposal("s2", "Second")!.task).toMatchObject({ status: "done", takenBy: "s3" });
    expect(findProposal("s2", "First")!.task.status).toBe("done");
    // One already handled, or made up: it says which are left.
    await expect(RESOLVE_TASK_TOOL.run({ task: second.id }, { chat: "s3" })).rejects.toThrow(/Pending:\n- .*: Third$/);
    await setPendingTaskStatus("E:/solved", findProposal("s2", "Third")!.task.id, "dismissed");
    await expect(RESOLVE_TASK_TOOL.run({ task: "Third" }, { chat: "s3" })).rejects.toThrow("none pending");
    setSessionBridge(null);
  });

  it("is left out of a project's sessions, and keeps its place in the fixed order", () => {
    expect(proposeTaskToolsFor("thread")).toEqual([]);
    const names = sessionToolsFor("chat").map((d) => d.mcpName);
    expect(names.slice(-6)).toEqual(["propose_task", "resolve_task", "propose_goal", "mark_chapter", "room_post", "room_read"]);
  });
});
