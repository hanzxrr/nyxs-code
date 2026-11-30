// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTranslations } from "@/lib/i18n";
import { getClaudeCodeTasks, observeClaudeCodeMessage, runningTasksByChat } from "@/lib/claudeCodeTasks";
import { latestStep, setSessionDirectory } from "@/lib/sessionDirectory";
import { AgentsCard } from "@/components/message/AgentsCard";
import { CreatedSessionsCard } from "@/components/message/SessionCards";

vi.mock("@/lib/claudeCode", () => ({ stopClaudeCodeTask: vi.fn(async () => true) }));

const t = getTranslations("en-US");
afterEach(cleanup);

type Json = Record<string, unknown>;
const sys = (run: string, msg: Json) => observeClaudeCodeMessage(run, "s1", { type: "system", ...msg }, "chat-1");

describe("background work of a chat", () => {
  it("counts the sub-agents sent to the background, not their own steps or finished ones", () => {
    sys("r1", { subtype: "task_started", task_id: "a1", tool_use_id: "use-1", description: "Review the tests", task_type: "local_agent", is_backgrounded: true });
    sys("r1", { subtype: "task_started", task_id: "b1", tool_use_id: "use-x", description: "sleep 20", task_type: "local_bash", is_backgrounded: false });
    expect(runningTasksByChat().get("chat-1")).toBe(1);
    sys("r1", { subtype: "task_progress", task_id: "a1", description: "Reading payments.test.ts" });
    expect(getClaudeCodeTasks().find((x) => x.id === "a1")?.progress).toBe("Reading payments.test.ts");
    sys("r1", { subtype: "task_updated", task_id: "a1", patch: { status: "completed" } });
    sys("r1", { subtype: "task_notification", task_id: "a1", status: "completed", summary: "1 test fails in refund()" });
    const done = getClaudeCodeTasks().find((x) => x.id === "a1");
    expect(done?.status).toBe("completed");
    expect(done?.summary).toBe("1 test fails in refund()");
    expect(runningTasksByChat().get("chat-1")).toBeUndefined();
  });
});

describe("AgentsCard", () => {
  it("follows the reply's sub-agents: what each does now, then what it found", () => {
    sys("r2", { subtype: "task_started", task_id: "a2", tool_use_id: "use-2", description: "Find old API calls", task_type: "local_agent", is_backgrounded: true });
    sys("r2", { subtype: "task_started", task_id: "a3", tool_use_id: "use-3", description: "Measure checkout", task_type: "local_agent", is_backgrounded: true });
    render(<AgentsCard toolIds="use-2 use-3 use-other" />);
    expect(screen.getByText(t.chatUi.agentsCard)).toBeTruthy();
    expect(screen.getByText("Find old API calls")).toBeTruthy();
    expect(screen.getByText(t.chatUi.agentsRunning.replace("{n}", "2"), { exact: false })).toBeTruthy();
    act(() => sys("r2", { subtype: "task_progress", task_id: "a2", description: "Searching /v1/charges" }));
    expect(screen.getByText("Searching /v1/charges")).toBeTruthy();
    act(() => sys("r2", { subtype: "task_notification", task_id: "a2", status: "completed", summary: "3 calls left in checkout.ts" }));
    expect(screen.getByText("3 calls left in checkout.ts")).toBeTruthy();
    expect(screen.getByText(t.chatUi.agentsRunning.replace("{n}", "1"), { exact: false })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: t.chatUi.stopAgent })).toHaveLength(1);
  });

  it("draws nothing for a stretch without sub-agents", () => {
    const { container } = render(<AgentsCard toolIds="use-none" />);
    expect(container.innerHTML).toBe("");
  });
});

describe("CreatedSessionsCard", () => {
  it("shows every created session in one card with its state and what it is doing", () => {
    act(() =>
      setSessionDirectory([
        { id: "p", title: "Migration plan", working: false },
        { id: "c1", title: "Migrate checkout", parentId: "p", working: true, activity: "Edit checkout.ts" },
        { id: "c2", title: "Fix refund", parentId: "p", working: false, waiting: true },
      ]),
    );
    render(<CreatedSessionsCard chatId="p" titles={"Migrate checkout\nFix refund"} />);
    expect(screen.getByText(t.chatUi.newSessions)).toBeTruthy();
    expect(screen.getByText("Edit checkout.ts")).toBeTruthy();
    expect(screen.getByText(t.chatUi.sessionWorking)).toBeTruthy();
    expect(screen.getByText(t.chatUi.sessionWaiting)).toBeTruthy();
    act(() =>
      setSessionDirectory([
        { id: "p", title: "Migration plan", working: false },
        { id: "c1", title: "Migrate checkout", parentId: "p", working: false },
        { id: "c2", title: "Fix refund", parentId: "p", working: false, waiting: true },
      ]),
    );
    expect(screen.getByText(t.chatUi.sessionDone)).toBeTruthy();
    expect(screen.getByText(t.chatUi.sessionsDone.replace("{done}", "1").replace("{total}", "2"))).toBeTruthy();
  });

  it("opens a session on a click", () => {
    act(() => setSessionDirectory([{ id: "c9", title: "Optimize taxes", parentId: "p9", working: true }]));
    const opened = vi.fn();
    window.addEventListener("nyxs:open-session", (e) => opened((e as CustomEvent<string>).detail));
    render(<CreatedSessionsCard chatId="p9" titles="Optimize taxes" />);
    fireEvent.click(screen.getByRole("button", { name: `${t.chatUi.openSession}: Optimize taxes` }));
    expect(opened).toHaveBeenCalledWith("c9");
  });
});

describe("latestStep", () => {
  it("reads a reply's latest step from its tool markers", () => {
    const content = "Looking.\n\n⟦TOOL⟧t1⟦SEP⟧Read⟦SEP⟧src/a.ts⟦/TOOL⟧\n\n⟦TOOLEND⟧t1⟦SEP⟧ok⟦/TOOLEND⟧⟦TOOL⟧t2⟦SEP⟧Edit⟦SEP⟧src/b.ts⟦/TOOL⟧";
    expect(latestStep(content)).toBe("Edit src/b.ts");
    expect(latestStep("no tools yet")).toBeUndefined();
  });
});
