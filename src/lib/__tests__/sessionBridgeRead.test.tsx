// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/chatStore";
import type { SessionSummary } from "@/lib/sessionStorage";

// A session nobody opened since the app started is in memory without its messages: reading it from
// another session said "(no messages)" of one with nineteen.

const storage = vi.hoisted(() => ({ readSession: vi.fn(), saveSession: vi.fn(async () => undefined) }));
vi.mock("@/lib/sessionStorage", async (original) => ({ ...(await original<typeof import("@/lib/sessionStorage")>()), ...storage }));

import { sessionBridge } from "@/lib/sessionBridge";
import { sessionToolFor } from "@/lib/sessionTools";
import { useSessionBridge } from "@/lib/useSessionBridge";

const WS = "E:\\proj";
const message = (id: string, content: string) => ({ id, role: "user" as const, content });
const summary = (id: string) => ({ id, title: `Title ${id}`, workspace: WS, modifiedAt: 1 }) as SessionSummary;
const setChats = vi.fn();
const refreshSessions = vi.fn();
const buildChatHistory = vi.fn();
const tool = sessionToolFor("ReadSession")!;

function mount(chats: Chat[], hydrated: string[]) {
  const deps = {
    chats, sessions: [summary("closed"), summary("open")], setChats, refreshSessions, buildChatHistory,
    liveChatsRef: { current: chats }, hydratedRef: { current: new Set(hydrated) },
    abortControllers: { current: new Map() }, turnsDone: { current: new Map() }, workspace: WS,
  };
  renderHook(() => useSessionBridge(deps as unknown as Parameters<typeof useSessionBridge>[0]));
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

it("reads a session that isn't loaded from disk, and leaves it as it was", async () => {
  const chat: Chat = { id: "closed", title: "Closed", messages: [], workspace: WS };
  storage.readSession.mockResolvedValue({ ...chat, messages: [message("1", "first"), message("2", "second")] });
  mount([chat], []);
  expect(await tool.run({ session_id: "closed", last: 1 }, { chat: "open" })).toBe('Session "Closed" (closed):\n\n[User]: second');
  expect(storage.readSession).toHaveBeenCalledWith(WS, "closed");
  for (const touched of [setChats, refreshSessions, buildChatHistory, storage.saveSession]) expect(touched).not.toHaveBeenCalled();
  expect(chat.messages).toEqual([]);
});

it("fails when its files can't be read, instead of saying it has no messages", async () => {
  storage.readSession.mockRejectedValue(new Error("Couldn't read closed.jsonl"));
  mount([{ id: "closed", title: "Closed", messages: [], workspace: WS }], []);
  await expect(tool.run({ session_id: "closed" }, { chat: "open" })).rejects.toThrow("Couldn't read closed.jsonl");
});

it("reads a loaded session from memory, where its latest messages are", async () => {
  mount([{ id: "open", title: "Open", messages: [message("1", "not saved yet")], workspace: WS }], ["open"]);
  expect((await sessionBridge()!.read("open", 5))?.messages).toEqual([{ role: "user", content: "not saved yet" }]);
  expect(storage.readSession).not.toHaveBeenCalled();
});

it("finds a listed session that isn't in memory at all, and no other", async () => {
  storage.readSession.mockResolvedValue({ id: "closed", title: "", messages: [message("1", "hi")] });
  mount([], []);
  expect((await sessionBridge()!.read("closed", 5))?.title).toBe("Title closed");
  await expect(tool.run({ session_id: "nobody" }, { chat: "open" })).rejects.toThrow("No session nobody");
});
