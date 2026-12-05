// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProjectOverview } from "../ProjectOverview";
import { getTranslations } from "@/lib/i18n";
import type { ProjectEntry, ThreadEntry } from "@/lib/projects/projectDirectory";
import { resetSessionMarksForTests, sessionMarks } from "@/lib/sessionMarks";

vi.mock("@/lib/scheduledTasks", () => ({ loadRoutines: async () => ({ tasks: [] }) }));

const t = getTranslations("en-US").projects;
const tp = t.panel;
const DAY = 24 * 60 * 60_000;

const thread = (id: string, title: string, extra: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id, projectId: "p", title, threadTitle: title, group: "review", updatedAt: Date.now(), replies: 1, streaming: false, blocked: false, ...extra,
});
const entryOf = (threads: ThreadEntry[]): ProjectEntry => ({
  project: { id: "p", name: "Shop", createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: "c", memoryPath: "" },
  threads,
  coordinator: { streaming: false, blocked: false },
  dot: null,
});

function renderPanel(threads: ThreadEntry[]) {
  const handlers = {
    onDeleteThread: vi.fn(),
    onThreadSettings: vi.fn(),
    onSaveThread: vi.fn(async () => {}),
    onSetThreadStatus: vi.fn(async () => {}),
    onSaveProject: vi.fn(async () => {}),
    onOpenSettings: vi.fn(),
    onHide: vi.fn(),
  };
  render(<ProjectOverview entry={entryOf(threads)} activeId={null} onOpenScheduled={() => {}} {...handlers} />);
  return handlers;
}

const headings = () => screen.queryAllByRole("button", { expanded: true }).filter((b) => b.closest("h3")).map((b) => b.textContent);
const rowTitles = () => screen.getAllByRole("button", { name: /^Options for / }).map((b) => b.getAttribute("aria-label")!.replace("Options for ", ""));
const options = (title: string) => screen.getByRole("button", { name: tp.threadOptions.replace("{title}", title) });

beforeEach(() => {
  localStorage.clear();
  resetSessionMarksForTests();
});
afterEach(cleanup);

describe("a thread row's time and options button", () => {
  it("swap under one condition, so they never show on top of each other", () => {
    renderPanel([thread("t-1", "Fix checkout", { group: "working" })]);
    const actions = options("Fix checkout").parentElement!;
    const time = screen.getByText(t.timeNow);
    const variants = (el: Element) => el.className.split(/\s+/).filter((c) => c.startsWith("group-"));
    // Focus given back by a dialog after a mouse click must not keep the button up: only the
    // pointer, or the keyboard on it, shows it.
    expect(actions.className).not.toContain("focus-within");
    expect(variants(actions).map((c) => c.replace(/:opacity-100$/, ""))).toEqual(variants(time).map((c) => c.replace(/:invisible$/, "")));
    for (const b of actions.querySelectorAll("button")) expect(b.classList.contains("row-action")).toBe(true);
  });

  it("shows the first line of the thread's last report under its title", () => {
    renderPanel([thread("t-1", "Fix checkout", { preview: "\nFound the slow query.\nMore detail" })]);
    expect(screen.getByText("Found the slow query.")).toBeTruthy();
  });
});

describe("grouping and sorting", () => {
  it("groups by status with pinned threads first, and folds a group", () => {
    renderPanel([thread("a", "Alpha"), thread("b", "Beta", { group: "working" }), thread("c", "Gamma", { group: "working" })]);
    expect(headings()).toEqual([`${t.groupWorking} · 2`, `${t.groupReview} · 1`]);
    fireEvent.click(options("Gamma"));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${tp.pin}`) }));
    expect(sessionMarks().pinned).toEqual(["c"]);
    expect(headings()).toEqual([`${tp.pinnedGroup} · 1`, `${t.groupWorking} · 1`, `${t.groupReview} · 1`]);
    fireEvent.click(screen.getByRole("button", { name: `${t.groupWorking} · 1` }));
    expect(rowTitles()).toEqual(["Gamma", "Alpha"]);
  });

  it("groups by date or not at all, sorts by name, and remembers it", () => {
    const now = Date.now();
    renderPanel([thread("a", "Zeta", { updatedAt: now }), thread("b", "Alpha", { updatedAt: now - 40 * DAY })]);
    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(`^${tp.groupBy}`) }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: tp.groupDate }));
    expect(headings()).toEqual([`${tp.today} · 1`, `${tp.older} · 1`]);

    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${tp.groupBy}`) }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: tp.groupNone }));
    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(`^${tp.sortBy}`) }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: tp.sortName }));
    expect(headings()).toEqual([]);
    expect(rowTitles()).toEqual(["Alpha", "Zeta"]);

    cleanup();
    renderPanel([thread("a", "Zeta"), thread("b", "Alpha")]);
    expect(rowTitles()).toEqual(["Alpha", "Zeta"]);
    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.resetDefaults }));
    expect(headings()).toEqual([`${t.groupReview} · 2`]);
    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    expect((screen.getByRole("menuitem", { name: tp.resetDefaults }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a status dot instead of the mascot when Mascots is off", () => {
    renderPanel([thread("a", "Alpha")]);
    const row = options("Alpha").closest(".group")!;
    expect(row.querySelector("svg, canvas, img")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tp.filter }));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(`^${tp.show}`) }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: tp.showMascots }));
    expect(row.querySelector(".bg-emerald-500.h-2")).toBeTruthy();
  });
});

describe("searching threads", () => {
  it("filters by title and says when nothing matches", () => {
    renderPanel([thread("a", "Fix checkout"), thread("b", "Write docs")]);
    fireEvent.click(screen.getByRole("button", { name: tp.searchThreads }));
    const box = screen.getByRole("textbox", { name: tp.searchThreads });
    fireEvent.change(box, { target: { value: "CHECK" } });
    expect(rowTitles()).toEqual(["Fix checkout"]);
    fireEvent.change(box, { target: { value: "nothing" } });
    expect(screen.getByText(tp.noMatches)).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(rowTitles()).toHaveLength(2);
  });
});

describe("a thread's menu", () => {
  it("opens on a right click and runs its letters", () => {
    const h = renderPanel([thread("a", "Alpha")]);
    fireEvent.contextMenu(options("Alpha").closest(".group")!);
    const menu = screen.getByRole("menu", { name: tp.threadOptions.replace("{title}", "Alpha") });
    for (const label of [tp.markUnread, tp.rename, tp.pin, tp.addReminder, tp.resolve, t.threadSettings, t.header.sendFeedback, tp.delete]) {
      expect(within(menu).getByRole("menuitem", { name: new RegExp(`^${label}`) })).toBeTruthy();
    }
    fireEvent.keyDown(document, { key: "u" });
    expect(sessionMarks().unread).toEqual(["a"]);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(options("Alpha"));
    fireEvent.keyDown(document, { key: "d" });
    expect(h.onDeleteThread).toHaveBeenCalledWith("a");
  });

  it("resolves and reopens, and opens the thread's settings", () => {
    const h = renderPanel([thread("a", "Alpha"), thread("b", "Beta", { group: "resolved", status: "resolved" })]);
    fireEvent.click(options("Alpha"));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.resolve }));
    expect(h.onSetThreadStatus).toHaveBeenCalledWith("a", "resolved");
    fireEvent.click(options("Beta"));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.reopen }));
    expect(h.onSetThreadStatus).toHaveBeenCalledWith("b", "review");
    fireEvent.click(options("Beta"));
    fireEvent.click(screen.getByRole("menuitem", { name: t.threadSettings }));
    expect(h.onThreadSettings).toHaveBeenCalledWith("b");
  });

  it("sets a reminder for tomorrow at this time, and removes it", () => {
    const h = renderPanel([thread("a", "Alpha", { settings: { focus: "Bug" } })]);
    fireEvent.click(options("Alpha"));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(`^${tp.addReminder}`) }));
    const before = Date.now();
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${tp.tomorrow}`) }));
    const saved = (h.onSaveThread.mock.calls[0] as unknown as [string, { title: string; settings: { focus: string; remindAt: number } }])[1];
    expect(saved.settings.focus).toBe("Bug");
    const tomorrow = new Date(before);
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(Math.abs(saved.settings.remindAt - tomorrow.getTime())).toBeLessThan(5_000);

    cleanup();
    const h2 = renderPanel([thread("a", "Alpha", { settings: { focus: "Bug", remindAt: before + DAY } })]);
    expect(screen.getByRole("img", { name: /^Reminder: / })).toBeTruthy();
    fireEvent.click(options("Alpha"));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${tp.addReminder}`) }));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.removeReminder }));
    expect(h2.onSaveThread).toHaveBeenCalledWith("a", { title: "Alpha", settings: { focus: "Bug" } });
  });

  it("sets a reminder at a custom time", () => {
    const h = renderPanel([thread("a", "Alpha")]);
    fireEvent.click(options("Alpha"));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(`^${tp.addReminder}`) }));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.customTime }));
    fireEvent.change(screen.getByLabelText(tp.customTime), { target: { value: "2031-05-04T09:30" } });
    fireEvent.click(screen.getByRole("button", { name: tp.setReminder }));
    expect(h.onSaveThread).toHaveBeenCalledWith("a", { title: "Alpha", settings: { remindAt: new Date(2031, 4, 4, 9, 30).getTime() } });
  });
});

describe("renaming a thread in place", () => {
  it("saves on Enter with its settings, and Escape cancels", () => {
    const h = renderPanel([thread("a", "Alpha", { settings: { focus: "Bug" } })]);
    fireEvent.click(options("Alpha"));
    fireEvent.keyDown(document, { key: "r" });
    const input = screen.getByRole("textbox", { name: `${tp.rename}: Alpha` });
    fireEvent.change(input, { target: { value: "  Alpha two " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.onSaveThread).toHaveBeenCalledWith("a", { title: "Alpha two", settings: { focus: "Bug" } });
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(options("Alpha"));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${tp.rename}`) }));
    fireEvent.change(screen.getByRole("textbox", { name: `${tp.rename}: Alpha` }), { target: { value: "Nope" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: `${tp.rename}: Alpha` }), { key: "Escape" });
    expect(h.onSaveThread).toHaveBeenCalledTimes(1);
  });
});

describe("the panel's header and tabs", () => {
  it("adds the Scheduled tasks tab per project, and removes it with a right click", async () => {
    renderPanel([]);
    fireEvent.click(screen.getByRole("button", { name: tp.addView }));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.viewScheduled }));
    await act(async () => {});
    expect(screen.getByRole("tab", { name: t.tabScheduled }).getAttribute("aria-selected")).toBe("true");
    cleanup();
    renderPanel([]);
    fireEvent.contextMenu(screen.getByRole("tab", { name: t.tabScheduled }));
    fireEvent.click(screen.getByRole("menuitem", { name: tp.removeView }));
    expect(screen.queryByRole("tab", { name: t.tabScheduled })).toBeNull();
  });

  it("widens, hides, and opens the instructions from the Context tab", () => {
    const h = renderPanel([]);
    const aside = screen.getByRole("tablist").closest("aside")!;
    expect(aside.style.width).toBe("440px");
    fireEvent.click(screen.getByRole("button", { name: tp.expand }));
    expect(parseInt(aside.style.width)).toBeGreaterThan(440);
    // Its left edge drags its width, and leaves "expanded"; a double click goes back to 440.
    const edge = aside.querySelector("[data-panel-resize]")!;
    fireEvent.mouseDown(edge, { clientX: 500 });
    fireEvent.mouseMove(document, { clientX: 400 });
    fireEvent.mouseUp(document);
    expect(screen.getByRole("button", { name: tp.expand })).toBeTruthy();
    fireEvent.doubleClick(edge);
    expect(aside.style.width).toBe("440px");
    fireEvent.click(screen.getByRole("button", { name: t.header.hidePanel }));
    expect(h.onHide).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: tp.tabContext }));
    expect(screen.getByText(tp.noFiles)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${tp.instructions}`) }));
    expect(h.onOpenSettings).toHaveBeenCalledWith("memory");
  });
});
