// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryChange } from "@/lib/memory/memoryStore";

const fake = vi.hoisted(() => ({
  calls: [] as [string, Record<string, unknown>][],
  answers: {} as Record<string, unknown>,
  roles: new Set<string>(),
  offer: true,
  workspace: "E:/app",
}));
vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    fake.calls.push([cmd, args]);
    const answer = fake.answers[cmd];
    if (answer instanceof Error) throw answer;
    return answer;
  },
}));
vi.mock("@/lib/sessionBridge", () => ({ sessionBridge: () => ({ workspaceOf: () => fake.workspace }) }));
vi.mock("@/lib/projects/projectDirectory", () => ({ projectRoleOf: (chat?: string) => (chat && fake.roles.has(chat) ? { projectId: "p", role: "thread" } : null) }));
vi.mock("@/lib/memorySettings", () => ({ offerToSaveEnabled: () => fake.offer }));
vi.mock("@/lib/skills", () => ({ loadClaudeMemory: async () => "Folder: `C:/mem`\n\n- [Auth](C:/mem/auth.md) — Uses JWT" }));

import { Message } from "@/components/Message";
import { MemoryLine, type MemoryCall } from "@/components/message/MemoryLine";
import { getTranslations } from "@/lib/i18n";
import { dueNotesText } from "@/lib/memory/dueNotes";
import { handleMemoryMcp } from "@/lib/memory/memoryMcp";
import { cliNotesPrompt, notesToolsFor } from "@/lib/memory/memoryPrompt";
import { changeFor } from "@/lib/memory/memoryStore";
import { memoryCallRef, topicKey } from "@/lib/memory/names";
import { writtenNoteReview } from "@/lib/memory/writtenNotes";
import { checkPermission } from "@/lib/permissions";
import { buildToolDetail, describeToolCall } from "@/lib/toolDetail";

const t = getTranslations("en-US").chatUi;
const change = (over: Partial<MemoryChange> = {}): MemoryChange => ({
  id: "c1",
  at: 10,
  chat: "chat",
  topic: "auth",
  title: "Auth model",
  description: "Uses JWT",
  text: "Tokens live **15 minutes**.",
  action: "saved",
  replaced: [],
  path: "C:/mem/auth.md",
  undone: false,
  ...over,
});
const note = { topic: "auth", title: "Auth model", description: "Uses JWT", type: "project", text: "Uses JWT" };
const call = (name: string, args: Record<string, unknown>, chat = "chat") => handleMemoryMcp({ id: 1, method: "tools/call", params: { name, arguments: args } }, chat);
const textOf = (r: Record<string, unknown>) => ((r.result as { content: { text: string }[] }).content[0] ?? { text: "" }).text;

beforeEach(() => {
  fake.calls = [];
  fake.answers = {};
  fake.roles.clear();
  fake.offer = true;
  fake.workspace = "E:/app";
});
afterEach(cleanup);

describe("the notes' tools", () => {
  it("save a note and name the ones to look at", async () => {
    fake.answers.nyxs_memory_save = { change: change({ replaced: [{ topic: "old-auth", title: "Old auth" }] }), similar: [{ topic: "login", description: "Login uses cookies" }], due: [{ topic: "ci", days: 120 }] };
    const text = textOf(await call("save_memory", { ...note, replaces: ["old-auth"] }));
    expect(fake.calls[0]).toEqual(["nyxs_memory_save", { workspace: "E:/app", note: { ...note, replaces: ["old-auth"] }, chat: "chat" }]);
    expect(text).toContain("old-auth");
    expect(text).toContain("- login: Login uses cookies");
    expect(text).toContain("ci (120 days)");
  });

  it("give the backend's refusal to the agent", async () => {
    fake.answers.nyxs_memory_save = new Error("Not saved: there is already a note");
    const r = await call("save_memory", note);
    expect((r.result as { isError?: boolean }).isError).toBe(true);
    expect(textOf(r)).toContain("already a note");
  });

  it("stay out of a Nyxs project and of another machine", async () => {
    fake.roles.add("thread");
    expect(notesToolsFor("E:/app", "thread")).toBe(false);
    expect(notesToolsFor("ssh://host/app", "chat")).toBe(false);
    expect((((await call("save_memory", note, "thread")).result ?? {}) as { isError?: boolean }).isError).toBe(true);
    expect(fake.calls).toEqual([]);
  });

  it("never ask, by either name", () => {
    for (const name of ["SaveMemory", "ForgetMemory", "mcp__nyxs-memory__save_memory"]) expect(checkPermission(name, note, "ask", [])).toBe("allow");
    expect(checkPermission("mcp__other__save_memory", note, "ask", [])).toBe("ask");
  });
});

describe("the notes in a CLI agent's prompt", () => {
  it("are the index and how to save, or the index alone without the tools", async () => {
    const full = await cliNotesPrompt("E:/app", "chat", true);
    expect(full).toContain("auth.md");
    expect(full).toContain("recall_memory");
    expect(full).toContain("without asking first");
    const bare = await cliNotesPrompt("E:/app", "chat", false);
    expect(bare).toContain("auth.md");
    expect(bare).not.toContain("save_memory");
  });

  it("only save when asked with the setting off", async () => {
    fake.offer = false;
    expect(await cliNotesPrompt("E:/app", "chat", true)).toContain("only when the user asks");
  });

  it("say which notes are due", () => {
    expect(dueNotesText([])).toBe("");
    expect(dueNotesText([{ topic: "ci", days: 91 }])).toContain("ci (91 days)");
  });
});

describe("a note Claude Code wrote", () => {
  const input = { tool_name: "Write", cwd: "E:/app", tool_input: { file_path: "C:\\Users\\a\\.claude\\projects\\E--app\\memory\\auth.md" } };

  it("comes back with the ones like it", async () => {
    fake.answers.nyxs_memory_review = { similar: [{ topic: "login", description: "Cookies" }], due: [] };
    expect(await writtenNoteReview(input)).toContain("- login: Cookies");
    fake.answers.nyxs_memory_review = { similar: [], due: [] };
    expect(await writtenNoteReview(input)).toBeNull();
  });

  it("is told from the index and from any other file without asking the backend", async () => {
    for (const file_path of ["E:/app/src/auth.md", "C:/x/memory/MEMORY.md", "C:/x/memory/auth.ts"]) expect(await writtenNoteReview({ ...input, tool_input: { file_path } })).toBeNull();
    expect(await writtenNoteReview({ ...input, tool_name: "Read" })).toBeNull();
    expect(fake.calls).toEqual([]);
  });
});

describe("the memory line", () => {
  const saved = (over: Partial<MemoryCall> = {}): MemoryCall => ({ ref: "save:auth", title: "Auth model", update: false, running: false, ...over });
  const show = (calls: MemoryCall[], changes: MemoryChange[]) => {
    fake.answers.nyxs_memory_changes = changes;
    return render(<MemoryLine chatId={`chat-${++chats}`} calls={JSON.stringify(calls)} />);
  };
  let chats = 0;
  // Each test's own folder: the changes of one are read once and kept.
  beforeEach(() => void (fake.workspace = `E:/app-${chats}`));
  const text = (c: HTMLElement) => c.textContent ?? "";

  it("finds the chat's latest change on the topic, however it was written", () => {
    expect(topicKey("Modelo de sesión")).toBe("modelo-de-sesion");
    expect(describeToolCall("mcp__nyxs-memory__save_memory", { topic: "Auth.md" })).toEqual({ name: "SaveMemory", detail: "Auth.md" });
    const ref = memoryCallRef("SaveMemory", "Auth.md");
    expect(ref).toBe("save:auth");
    expect(memoryCallRef("RecallMemory", "auth")).toBeNull();
    const list = [change(), change({ id: "c2", at: 20 }), change({ id: "c3", at: 30, chat: "other" }), change({ id: "c4", at: 40, action: "forgotten" })];
    expect(changeFor(list, "chat", ref!)?.id).toBe("c2");
    expect(changeFor(list, "chat", "forget:auth")?.id).toBe("c4");
  });

  it("knows from the call the note's title and whether it changes one", async () => {
    expect((await buildToolDetail("SaveMemory", note)).note).toEqual({ title: "Auth model", update: false });
    expect((await buildToolDetail("mcp__nyxs-memory__save_memory", { ...note, replaces: ["Auth.md"] })).note).toEqual({ title: "Auth model", update: true });
  });

  it("says what is being saved, then opens the note", async () => {
    const { container, rerender } = show([saved({ running: true })], [change({ chat: null })]);
    expect(text(container)).toBe(t.memoryAdding.replace("{title}", "Auth model"));
    rerender(<MemoryLine chatId={`chat-${chats}`} calls={JSON.stringify([saved()])} />);
    const line = await screen.findByRole("button");
    expect(line.textContent).toBe(t.memoryAdded.replace("{title}", "Auth model"));
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("15 minutes")).toBeNull();
    fireEvent.click(line);
    expect(screen.getByText("15 minutes")).toBeTruthy();
    expect(screen.getByText(t.memoryOpen)).toBeTruthy();
  });

  it("undoes a change, or says it can't", async () => {
    const { container } = show([saved()], [change({ chat: null })]);
    fake.answers.nyxs_memory_undo = true;
    fireEvent.click(await screen.findByRole("button"));
    fake.answers.nyxs_memory_changes = [change({ chat: null, undone: true, path: null })];
    fireEvent.click(screen.getByText(t.memoryUndo));
    await waitFor(() => expect(text(container)).toBe(t.memoryUndone.replace("{title}", "Auth model")));
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();

    fake.workspace += "-late";
    show([saved({ ref: "save:late" })], [change({ id: "late", topic: "late", chat: null })]);
    fake.answers.nyxs_memory_undo = false;
    fireEvent.click(await screen.findByRole("button"));
    fireEvent.click(screen.getByText(t.memoryUndo));
    expect(await screen.findByText(t.memoryUndoRefused)).toBeTruthy();
    expect(screen.queryByText(t.memoryUndo)).toBeNull();
  });

  it("names the note it replaces, and counts several in one line", async () => {
    const db = change({ id: "db", topic: "db", title: "Database", description: "Postgres 18", chat: null, replaced: [{ topic: "old", title: "Old database" }] });
    const one = show([saved({ ref: "save:db" })], [db]);
    expect((await screen.findByRole("button")).textContent).toBe(t.memoryReplaced.replace("{title}", "Database").replace("{old}", "Old database"));
    one.unmount();

    fake.workspace += "-many";
    show([saved({ ref: "save:db" }), saved({ ref: "save:ui", title: "Look" })], [db, change({ id: "ui", topic: "ui", title: "Look", chat: null })]);
    const line = await screen.findByRole("button");
    expect(line.textContent).toBe(t.memoryAddedMany.replace("{count}", "2"));
    fireEvent.click(line);
    expect(screen.getByText("Postgres 18")).toBeTruthy();
    expect(screen.getAllByText(t.memoryUndo)).toHaveLength(2);
  });

  it("stays without its note once the change is no longer kept", () => {
    const { container } = show([saved({ ref: "save:gone", title: "Gone" })], []);
    expect(text(container)).toBe(t.memoryAdded.replace("{title}", "Gone"));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("takes the call out of the steps, and leaves there one that was refused", async () => {
    const call = (id: string, end: string) => `⟦TOOL⟧${id}⟦SEP⟧SaveMemory⟦SEP⟧gone⟦/TOOL⟧⟦TOOLEND⟧${id}⟦SEP⟧${end}⟦/TOOLEND⟧`;
    const message = (content: string) => ({ id: content, role: "assistant" as const, content });
    const { container, rerender } = render(<Message message={message(call("s1", "ok"))} chatId="chat-steps" />);
    expect(text(container)).toBe(t.memoryAdded.replace("{title}", "gone"));
    rerender(<Message message={message(call("s2", "err⟦SEP⟧Not saved"))} chatId="chat-steps" />);
    expect(text(container)).not.toContain(t.memoryAdded.replace("{title}", "gone"));
    expect(screen.getByRole("button", { expanded: false })).toBeTruthy();
  });
});
