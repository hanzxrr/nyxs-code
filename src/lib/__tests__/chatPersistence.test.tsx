// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { savedChat } from "./fixtures/savedChat";

const disk = {
  index: null as string | null,
  chats: new Map<string, string>(),
  /** Commands that fail like a file another process holds open. */
  failing: new Set<string>(),
  saves: [] as string[],
  /** A session's transcript pages, the last one first, and what holds the older ones back. */
  session: null as { meta: string; tail: string[]; before: string[]; gate: Promise<void> } | null,
};

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}, options?: { headers?: unknown }) => {
    if (disk.failing.has(cmd)) throw new Error("The process cannot access the file (os error 32)");
    switch (cmd) {
      case "nyxs_load_chat_index":
        return disk.index ?? "";
      case "nyxs_load_chat":
        return disk.chats.get(String(args.id)) ?? "";
      case "nyxs_load_chats":
        return "";
      case "nyxs_save_chat_index":
        disk.saves.push("index");
        disk.index = String(args.json);
        return null;
      case "nyxs_session_read_meta":
        return { transcript: "", meta: disk.session?.meta ?? "" };
      case "nyxs_session_read_tail":
        return { lines: disk.session?.tail ?? [], start: disk.session?.before.length ? 10 : 0, len: 20, mtime: 1 };
      case "nyxs_session_read_before":
        await disk.session?.gate;
        return { lines: disk.session?.before ?? [], start: 0, len: 20, mtime: 1 };
      case "nyxs_save_chat": {
        const { id, json } = savedChat(args, options);
        disk.saves.push(`chat ${id}`);
        disk.chats.set(id, json);
        return null;
      }
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  }),
}));

type Store = typeof import("@/lib/useChatStore");
let useChatStore: Store["useChatStore"];

const INDEX = JSON.stringify({
  version: 2,
  activeId: "c1",
  chats: [{ id: "c1", title: "Primer chat", workspace: null }, { id: "c2", title: "Otro", workspace: null }],
});
const CHAT = JSON.stringify({ messages: [{ id: "m1", role: "user", content: "hola" }] });

/** Past the 800 ms debounce after which the store saves. */
const afterSaveDelay = () => act(() => new Promise((r) => setTimeout(r, 950)));

beforeAll(async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  ({ useChatStore } = await import("@/lib/useChatStore"));
});

beforeEach(() => {
  disk.index = null;
  disk.chats.clear();
  disk.failing.clear();
  disk.saves = [];
  disk.session = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("chat persistence", () => {
  it("doesn't save an empty list over an index it couldn't read", async () => {
    disk.index = INDEX;
    disk.failing.add("nyxs_load_chat_index");
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    await afterSaveDelay();
    expect(disk.saves).not.toContain("index");
    expect(disk.index).toBe(INDEX);
  });

  it("doesn't save a chat it couldn't read as one with no messages", async () => {
    disk.index = INDEX;
    disk.chats.set("c1", CHAT);
    disk.failing.add("nyxs_load_chat");
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    await afterSaveDelay();
    expect(disk.saves).not.toContain("chat c1");
    expect(disk.chats.get("c1")).toBe(CHAT);
    expect(result.current.hydratedRef.current.has("c1")).toBe(false);
  });

  it("tells the user where a corrupt index was moved", async () => {
    const { currentFileNotice, dismissFileNotice } = await import("@/lib/fileNotices");
    disk.index = JSON.stringify({ version: 2, activeId: null, chats: [], setAside: "C:\\data\\chats\\index.json.corrupt" });
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    expect(currentFileNotice()).toEqual({
      kind: "chatIndexSetAside",
      file: "C:\\data\\chats\\index.json.corrupt",
      folder: "C:\\data\\chats",
    });
    dismissFileNotice();
  });

  it("rewrites only the chats that changed", async () => {
    disk.index = INDEX;
    disk.chats.set("c1", CHAT);
    disk.chats.set("c2", CHAT);
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    await act(() => result.current.ensureHydrated("c2").then(() => {}));
    await afterSaveDelay();
    disk.saves = [];
    act(() =>
      result.current.setChats((prev) =>
        prev.map((c) => (c.id === "c1" ? { ...c, messages: [...c.messages, { id: "m2", role: "assistant", content: "hola" } as never] } : c)),
      ),
    );
    await afterSaveDelay();
    // The index holds no messages, so it's the same and isn't written either.
    expect(disk.saves).toEqual(["chat c1"]);
  });

  it("saves during a long reply, whose chunks keep putting the save off", async () => {
    disk.index = INDEX;
    disk.chats.set("c1", CHAT);
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    await afterSaveDelay();
    disk.saves = [];
    vi.useFakeTimers();
    try {
      // A chunk every 200 ms for 6 s: each one used to restart the 800 ms wait.
      for (let i = 0; i < 30; i++) {
        await act(async () => {
          result.current.setChats((prev) =>
            prev.map((c) => (c.id === "c1" ? { ...c, messages: [{ id: "m1", role: "assistant", content: "x".repeat(i + 1) } as never] } : c)),
          );
          await vi.advanceTimersByTimeAsync(200);
        });
      }
      expect(disk.saves).toContain("chat c1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets go of a chat not opened lately once it's been on disk a while, and reads it again", async () => {
    const ids = ["c1", "c2", "c3", "c4"];
    disk.index = JSON.stringify({ version: 2, activeId: "c1", chats: ids.map((id) => ({ id, title: id, workspace: null })) });
    for (const id of ids) disk.chats.set(id, CHAT);
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    await act(() => result.current.ensureHydrated("c2").then(() => {}));
    await act(() => result.current.ensureHydrated("c4").then(() => {}));
    // c4 is replying: it stays whatever else is true of it.
    act(() => result.current.setChats((prev) => prev.map((c) => (c.id === "c4" ? { ...c, messages: c.messages.map((m) => ({ ...m, streaming: true })) } : c))));
    await afterSaveDelay();
    vi.useFakeTimers();
    try {
      await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
      act(() => result.current.setActiveId("c3"));
      await act(() => vi.advanceTimersByTimeAsync(1500));
    } finally {
      vi.useRealTimers();
    }
    const messagesOf = (id: string) => result.current.chats.find((c) => c.id === id)?.messages;
    expect(messagesOf("c2")).toEqual([]);
    expect(result.current.hydratedRef.current.has("c2")).toBe(false);
    expect(messagesOf("c1")).toHaveLength(1);
    expect(messagesOf("c4")).toHaveLength(1);
    const saves = disk.saves.length;
    await act(() => result.current.ensureHydrated("c2").then(() => {}));
    expect(messagesOf("c2")).toHaveLength(1);
    // Let go of, it was never written as an empty chat.
    expect(disk.saves.slice(saves)).not.toContain("chat c2");
    expect(JSON.parse(disk.chats.get("c2")!).messages).toHaveLength(1);
  });

  it("still saves when everything read fine", async () => {
    disk.index = INDEX;
    disk.chats.set("c1", CHAT);
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    expect(result.current.chats.find((c) => c.id === "c1")?.messages).toHaveLength(1);
    await afterSaveDelay();
    expect(disk.saves).toContain("index");
    expect(JSON.parse(disk.index!).chats).toHaveLength(2);
    expect(JSON.parse(disk.chats.get("c1")!).messages).toHaveLength(1);
  });

  it("shows a long session's last page first and waits for the rest before anything reads it", async () => {
    let letGo = () => {};
    const line = (id: string) => JSON.stringify({ id, role: "user", content: id });
    disk.session = {
      meta: JSON.stringify({ title: "Larga" }),
      tail: [line("m3")],
      before: [line("m1"), line("m2")],
      gate: new Promise<void>((r) => { letGo = r; }),
    };
    const { result } = renderHook(() => useChatStore());
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    let opened: Promise<boolean> = Promise.resolve(false);
    act(() => { opened = result.current.openSession("/proj", "s1"); });
    await waitFor(() => expect(result.current.activeId).toBe("s1"));
    expect(result.current.chats.find((c) => c.id === "s1")?.messages.map((m) => m.id)).toEqual(["m3"]);
    expect(result.current.hydratedRef.current.has("s1")).toBe(false);
    const whole = result.current.ensureHydrated("s1");
    await act(async () => {
      letGo();
      expect(await opened).toBe(true);
    });
    expect((await whole).map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(result.current.chats.find((c) => c.id === "s1")?.messages).toHaveLength(3);
    expect(result.current.hydratedRef.current.has("s1")).toBe(true);
  });
});
