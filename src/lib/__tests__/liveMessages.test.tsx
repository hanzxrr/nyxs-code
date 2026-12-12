// @vitest-environment jsdom
import { act, render, renderHook } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => (cmd.startsWith("nyxs_load") ? "" : null)),
}));

type Store = typeof import("@/lib/useChatStore");
type Live = typeof import("@/lib/liveMessages");
let useChatStore: Store["useChatStore"];
let live: Live;

beforeAll(async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  ({ useChatStore } = await import("@/lib/useChatStore"));
  live = await import("@/lib/liveMessages");
});

beforeEach(() => {
  vi.useRealTimers();
});

const reply = (content: string, streaming = true): ChatMessage => ({ id: "a1", role: "assistant", content, streaming });
const chat = (messages: ChatMessage[]): Chat => ({ id: "c1", title: "Chat", messages }) as Chat;
const append = (delta: string) => (m: ChatMessage) => ({ ...m, content: m.content + delta });

/** A store with one chat whose reply is streaming, committed. */
async function streamingStore() {
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useChatStore();
  });
  await act(async () => {
    hook.result.current.setChats([chat([{ id: "u1", role: "user", content: "hola" }, reply("")])]);
  });
  return { hook, renders: () => renders };
}

const contentIn = (cs: Chat[]) => cs[0]?.messages.find((m) => m.id === "a1")?.content;

describe("a reply being written", () => {
  it("reaches its row on every tick and the chats' state only now and then", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { hook, renders } = await streamingStore();
    const before = renders();
    act(() => {
      for (const d of ["Hola", ", ", "mundo"]) hook.result.current.patchMessage("c1", "a1", append(d));
    });
    // The app didn't re-render; whoever reads the chats sees the text.
    expect(renders()).toBe(before);
    expect(contentIn(hook.result.current.chats)).toBe("");
    expect(contentIn(hook.result.current.liveChatsRef.current)).toBe("Hola, mundo");
    expect(live.liveMessageOf("c1", "a1")?.content).toBe("Hola, mundo");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(contentIn(hook.result.current.chats)).toBe("Hola, mundo");
    // Folded in: the live copy is gone and the row reads the state again.
    expect(live.liveMessageOf("c1", "a1")).toBeUndefined();
    hook.unmount();
  });

  it("goes into the state at once when it stops streaming", async () => {
    const { hook } = await streamingStore();
    act(() => hook.result.current.patchMessage("c1", "a1", append("casi")));
    await act(async () => {
      hook.result.current.patchMessage("c1", "a1", (m) => ({ ...append(" listo")(m), streaming: false }));
    });
    const done = hook.result.current.chats[0].messages.find((m) => m.id === "a1");
    expect(done?.content).toBe("casi listo");
    expect(done?.streaming).toBe(false);
    expect(live.liveMessageOf("c1", "a1")).toBeUndefined();
    hook.unmount();
  });

  it("stays finished when another change is asked for in the same moment as the end", async () => {
    const { hook } = await streamingStore();
    act(() => hook.result.current.patchMessage("c1", "a1", append("casi")));
    // The turn ends and, before React applies it, something else changes the chats too (its
    // usage, its status): that second update's snapshot still has the live copy.
    await act(async () => {
      hook.result.current.patchMessage("c1", "a1", (m) => ({ ...append(" listo")(m), streaming: false }));
      hook.result.current.setChats((prev) => prev.map((c) => ({ ...c, title: "Hecho" })));
    });
    const done = hook.result.current.chats[0].messages.find((m) => m.id === "a1");
    expect(done?.streaming).toBe(false);
    expect(done?.content).toBe("casi listo");
    expect(hook.result.current.chats[0].title).toBe("Hecho");
    hook.unmount();
  });

  it("keeps every change made while React has yet to apply another one", async () => {
    const { hook } = await streamingStore();
    act(() => hook.result.current.patchMessage("c1", "a1", append("todo el texto")));
    // Something changes the chats as the turn ends, and the reply's last patches (its usage, the
    // point its session resumes from) come before React commits it.
    await act(async () => {
      hook.result.current.setChats((prev) => prev.map((c) => ({ ...c, title: "Hecho" })));
      hook.result.current.patchMessage("c1", "a1", append(", fin"));
      hook.result.current.patchMessage("c1", "a1", (m) => ({ ...m, tokens: 7 }));
      hook.result.current.patchMessage("c1", "a1", (m) => ({ ...m, responseMessages: [{ role: "assistant", content: "x" }] }));
      hook.result.current.patchMessage("c1", "a1", (m) => ({ ...m, streaming: false }));
    });
    const done = hook.result.current.chats[0].messages.find((m) => m.id === "a1");
    expect(done).toMatchObject({ content: "todo el texto, fin", tokens: 7, responseMessages: [{ role: "assistant", content: "x" }], streaming: false });
    hook.unmount();
  });

  it("never shows a leftover live copy over a finished reply", () => {
    live.setLiveMessage("c1", "a1", reply("viejo", true));
    const { result } = renderHook(() => live.useLiveMessage("c1", reply("final", false)));
    expect(result.current.content).toBe("final");
    expect(live.withLiveMessages([chat([reply("final", false)])])[0].messages[0].content).toBe("final");
    live.clearLiveMessages();
  });

  it("is kept by any other change to the chats", async () => {
    const { hook } = await streamingStore();
    act(() => hook.result.current.patchMessage("c1", "a1", append("texto")));
    await act(async () => {
      hook.result.current.setChats((prev) => prev.map((c) => ({ ...c, title: "Nuevo" })));
    });
    expect(hook.result.current.chats[0].title).toBe("Nuevo");
    expect(contentIn(hook.result.current.chats)).toBe("texto");
    // A tick that comes after builds on it.
    await act(async () => {
      hook.result.current.patchMessage("c1", "a1", append(" más"));
    });
    expect(contentIn(hook.result.current.liveChatsRef.current)).toBe("texto más");
    hook.unmount();
  });

  it("re-renders a row that reads it on each tick", async () => {
    const { hook } = await streamingStore();
    const seen: string[] = [];
    function Row({ message }: { message: ChatMessage }) {
      const m = live.useLiveMessage("c1", message);
      seen.push(m.content);
      return <span>{m.content}</span>;
    }
    const row = render(<Row message={hook.result.current.chats[0].messages[1]} />);
    act(() => hook.result.current.patchMessage("c1", "a1", append("uno")));
    act(() => hook.result.current.patchMessage("c1", "a1", append(" dos")));
    expect(row.container.textContent).toBe("uno dos");
    expect(seen).toContain("uno");
    row.unmount();
    hook.unmount();
  });
});
