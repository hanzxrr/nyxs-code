// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PendingTasksList } from "@/components/sidebar/PendingTasksList";
import { getTranslations } from "@/lib/i18n";
import { addPendingTask, pendingTasksOf, setPendingTaskStatus } from "@/lib/pendingTasks";
import { OPEN_SESSION_EVENT, setSessionDirectory } from "@/lib/sessionDirectory";

const host = vi.hoisted(() => ({ sent: [] as { chatId: string; text: string; shown?: string }[], started: [] as { title: string; prompt: string }[] }));
vi.mock("@/lib/sessionHost", () => ({
  sendAsUser: (chatId: string, text: string, shown?: string) => (host.sent.push({ chatId, text, shown }), true),
  startSessionWith: (title: string, prompt: string) => (host.started.push({ title, prompt }), true),
}));

const t = getTranslations("en-US").sidebar;
const tc = getTranslations("en-US").chatUi;
const TITLE = "Language help doesn't start";
const opened: string[] = [];
const onOpen = (e: Event) => opened.push((e as CustomEvent<string>).detail);
let ws = "";
let n = 0;

beforeEach(async () => {
  ws = `E:/ws${n++}`;
  host.sent.length = host.started.length = opened.length = 0;
  window.addEventListener(OPEN_SESSION_EVENT, onOpen);
  setSessionDirectory([
    { id: "s1", title: "Update the compiler", working: false },
    { id: "s2", title: "Menu colors", working: false },
  ]);
  await addPendingTask(ws, { id: "t1", title: TITLE, message: "**Seen:** `tsserver.js` is gone.\n\n1. Pick the server\n2. Pin its version", fromSession: "s1", createdAt: Date.now() });
});
afterEach(() => {
  cleanup();
  window.removeEventListener(OPEN_SESSION_EVENT, onOpen);
});

const show = (activeChatId: string | null = "s2") => render(<PendingTasksList workspace={ws} activeChatId={activeChatId} />);
const openTask = () => {
  fireEvent.click(screen.getByRole("button", { name: TITLE }));
  return within(screen.getByRole("dialog", { name: TITLE }));
};

describe("the sidebar's pending tasks", () => {
  it("shows a task whole, with who proposed it and where it would go", () => {
    show();
    const card = openTask();
    expect(card.getByText("tsserver.js").tagName).toBe("CODE");
    expect(card.getByText("Pin its version")).toBeTruthy();
    expect(card.getByText("Menu colors")).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "Update the compiler" }));
    expect(opened).toEqual(["s1"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does it in the open session, with a short line in its chat", () => {
    show();
    fireEvent.click(openTask().getByRole("button", { name: tc.proposalDoHere }));
    expect(host.sent).toHaveLength(1);
    expect(host.sent[0]).toMatchObject({ chatId: "s2", shown: tc.proposalDoHereShown.replace("{title}", TITLE) });
    expect(host.sent[0].text).toContain("Pin its version");
    expect(opened).toEqual(["s2"]);
    expect(pendingTasksOf(ws)).toEqual([]);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("asks whether it's still needed and keeps it until the agent says it's done", async () => {
    show();
    fireEvent.click(openTask().getByRole("button", { name: t.pendingTaskCheck }));
    expect(host.sent[0].shown).toBe(t.pendingTaskCheckShown.replace("{title}", TITLE));
    expect(host.sent[0].text).toContain('task "t1"');
    expect(host.sent[0].text).toContain("don't change anything");
    expect(screen.getByText(TITLE)).toBeTruthy();
    openTask();
    await act(() => setPendingTaskStatus(ws, "t1", "done", "s2"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("without an open session only offers a new one", () => {
    show(null);
    const card = openTask();
    expect(card.queryByRole("button", { name: tc.proposalDoHere })).toBeNull();
    fireEvent.click(card.getByRole("button", { name: tc.proposalNewSession }));
    expect(host.started).toEqual([{ title: TITLE, prompt: expect.stringContaining("Pin its version") }]);
    expect(pendingTasksOf(ws)).toEqual([]);
  });

  it("closes with Escape, a click outside and a second click on its row", () => {
    show();
    const row = screen.getByRole("button", { name: TITLE });
    openTask();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    openTask();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    openTask();
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("dismisses it from its row", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: t.pendingTaskDismiss }));
    expect(pendingTasksOf(ws)).toEqual([]);
    expect(host.sent).toEqual([]);
  });
});
