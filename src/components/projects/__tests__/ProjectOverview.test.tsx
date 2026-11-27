// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProjectOverview } from "../ProjectOverview";
import type { ProjectEntry } from "@/lib/projects/projectDirectory";

const entry: ProjectEntry = {
  project: { id: "p", name: "Shop", createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: "c", memoryPath: "" },
  threads: [
    { id: "t-1", projectId: "p", title: "Fix checkout", threadTitle: "Fix checkout", group: "working", updatedAt: Date.now(), replies: 1, streaming: false, blocked: false },
  ],
  coordinator: { streaming: false, blocked: false },
  dot: null,
};

const variants = (el: Element) => el.className.split(/\s+/).filter((c) => c.startsWith("group-"));

describe("a thread row's time and actions", () => {
  it("swap under one condition, so they never show on top of each other", () => {
    render(<ProjectOverview entry={entry} activeId={null} onOpenScheduled={() => {}} onDeleteThread={() => {}} onThreadSettings={() => {}} />);
    const actions = screen.getByRole("button", { name: "Thread settings: Fix checkout" }).parentElement!;
    const time = screen.getByText("now");
    // Focus given back by the settings dialog after a mouse click must not keep the actions up:
    // only the pointer, or the keyboard on an action, shows them.
    expect(actions.className).not.toContain("focus-within");
    expect(time.className).not.toContain("focus-within");
    expect(variants(actions).map((c) => c.replace(/:opacity-100$/, ""))).toEqual(variants(time).map((c) => c.replace(/:invisible$/, "")));
    expect(variants(actions)).toContain("group-has-[.row-action:focus-visible]:opacity-100");
    for (const b of actions.querySelectorAll("button")) expect(b.classList.contains("row-action")).toBe(true);
  });
});
