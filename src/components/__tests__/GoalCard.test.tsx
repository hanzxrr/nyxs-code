// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalCard } from "@/components/goal/GoalCard";
import { GoalNoticeLine } from "@/components/goal/GoalNoticeLine";
import { newGoal, type ChatGoal } from "@/lib/goal";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").goal;
afterEach(cleanup);

const MIN = 60_000;
const card = (goal: ChatGoal, working = true, handlers = { onEdit: vi.fn(), onClear: vi.fn() }, sessionOutput?: number) => (
  <GoalCard chatId="c" goal={goal} working={working} sessionOutput={sessionOutput} {...handlers} />
);

describe("the goal card", () => {
  it("says it's active, with its time, turns and tokens, and what the last check said", () => {
    const goal = { ...newGoal("tests pass", Date.now() - 38 * MIN, 1000), turns: 3, lastReason: "2 tests fail" };
    const { container } = render(card(goal, true, undefined, 86_200));
    expect(container.querySelector(".goal-card-live")).not.toBeNull();
    const group = screen.getByRole("group");
    expect(group.textContent).toContain("Goal active");
    expect(group.textContent).toContain("· running 38 min · 3 turns · 85.2k tokens");
    expect(group.textContent).toContain("Last check: 2 tests fail");
  });

  it("says what it waits for while background work runs, with the light still going", () => {
    const goal: ChatGoal = { ...newGoal("audit done"), turns: 1, waiting: { agents: 5, shells: 1, since: Date.now() } };
    const { container } = render(card(goal, false));
    expect(container.querySelector(".goal-card-live")).not.toBeNull();
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Waiting for 5 sub-agents and 1 command to finish · checked once it's done");
    expect(status.className).toContain("goal-shimmer");
  });

  it("stays still when paused, shows no running clock, and says how to go on", () => {
    const { container } = render(card({ ...newGoal("x"), status: "paused", pausedBy: "user", turns: 2 }));
    expect(container.querySelector(".goal-card-live")).toBeNull();
    expect(screen.getByRole("group").textContent).toContain("Goal paused· 2 turns");
    expect(screen.getByRole("status").textContent).toBe(t.pausedByUser);
  });

  it("turns green and sends sparks when the goal is met on screen", () => {
    const goal = { ...newGoal("x", Date.now() - 52 * MIN), turns: 3 };
    const { container, rerender } = render(card(goal));
    expect(container.querySelectorAll(".goal-spark")).toHaveLength(0);
    rerender(card({ ...goal, status: "met", turns: 4, metAt: Date.now() }));
    expect(container.querySelector(".goal-card")?.className).toContain("bg-success");
    expect(container.querySelectorAll(".goal-spark")).toHaveLength(8);
    expect(screen.getByRole("group").textContent).toContain("Goal achieved· 52 min · 4 turns");
    expect(screen.queryByRole("button", { name: t.edit })).toBeNull();
  });

  it("doesn't throw sparks for a goal already met when it shows up", () => {
    const { container } = render(card({ ...newGoal("x"), status: "met", turns: 1, metAt: Date.now() }, false));
    expect(container.querySelectorAll(".goal-spark")).toHaveLength(0);
  });

  it("says when the goal couldn't be achieved, and why", () => {
    render(card({ ...newGoal("x"), status: "failed", turns: 2, failedAt: Date.now(), lastReason: "the API doesn't exist" }, false));
    const group = screen.getByRole("group");
    expect(group.textContent).toContain(t.titleFailed);
    expect(group.textContent).toContain("the API doesn't exist");
    expect(screen.queryByRole("button", { name: t.edit })).toBeNull();
  });

  it("edits and clears", () => {
    const handlers = { onEdit: vi.fn(), onClear: vi.fn() };
    render(card(newGoal("x"), false, handlers));
    fireEvent.click(screen.getByRole("button", { name: t.edit }));
    fireEvent.click(screen.getByRole("button", { name: t.clear }));
    expect(handlers.onEdit).toHaveBeenCalled();
    expect(handlers.onClear).toHaveBeenCalled();
  });
});

describe("a goal line in the chat", () => {
  it("is one line with the goal's time, turns and tokens, and the reason opens under it", () => {
    const { container } = render(<GoalNoticeLine notice={{ state: "notMet", turns: 1, reason: "the refund tests fail", durationMs: 4 * MIN, tokens: 85_000 }} />);
    expect(container.textContent).toBe("Goal not yet met… continuing(4 min · 1 turn · 85.0k tokens)");
    fireEvent.click(screen.getByRole("button", { name: t.showReason }));
    expect(container.textContent).toContain("the refund tests fail");
  });

  it("says what a waiting goal waits for, and a check-in's last word", () => {
    const { container, rerender } = render(<GoalNoticeLine notice={{ state: "waiting", turns: 0, agents: 5 }} />);
    expect(container.textContent).toBe("Goal waiting· checked once 5 sub-agents finish");
    rerender(<GoalNoticeLine notice={{ state: "checkin", turns: 0, agents: 1, shells: 1, waitedMs: 30 * MIN, last: true }} />);
    expect(container.textContent).toBe("Goal check-in· 1 sub-agent and 1 command still running after 30 min · the agent looks at it · no more check-ins until you write");
  });

  it("puts a failed goal's reason on its line", () => {
    const { container } = render(<GoalNoticeLine notice={{ state: "failed", turns: 2, reason: "the API doesn't exist" }} />);
    expect(container.textContent).toBe("Goal couldn't be achieved· the API doesn't exist");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
