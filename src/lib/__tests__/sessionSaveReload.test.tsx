// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { SessionDisk } from "./fixtures/sessionDisk";

/** What's left of a conversation when the app goes away in the middle of it: the session's transcript
 *  (useSessionAutosave) and the chat's own copy (useChatStore), and what the next start makes of both. */

const backend = vi.hoisted(() => ({ invoke: null as ((cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => Promise<unknown>) | null }));
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => backend.invoke!(cmd, args, options) }));

const WS = "E:/repo";
let disk: SessionDisk;
let useChatStore: typeof import("@/lib/useChatStore").useChatStore;
let useSessionAutosave: typeof import("@/lib/useSessionAutosave").useSessionAutosave;
let sync: typeof import("@/lib/sessionSync");
let live: typeof import("@/lib/liveMessages");
let finishBeforeClose: typeof import("@/lib/beforeClose").finishBeforeClose;
let saveWorkspace: typeof import("@/lib/workspace").saveWorkspace;

beforeAll(async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  ({ useChatStore } = await import("@/lib/useChatStore"));
  ({ useSessionAutosave } = await import("@/lib/useSessionAutosave"));
  ({ finishBeforeClose } = await import("@/lib/beforeClose"));
  ({ saveWorkspace } = await import("@/lib/workspace"));
  sync = await import("@/lib/sessionSync");
  live = await import("@/lib/liveMessages");
});

beforeEach(() => {
  vi.useFakeTimers();
  disk = new SessionDisk();
  backend.invoke = disk.invoke;
  saveWorkspace(WS);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const said = (id: string, at: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, role: "user", content: id, createdAt: at, ...extra }) as ChatMessage;

/** The app as it starts: the store with the sessions' autosave, as App wires them. */
async function start() {
  const onSaved = () => {};
  const hook = renderHook(() => {
    const store = useChatStore();
    useSessionAutosave({ ready: store.chatsReady, chats: store.chats, activeId: store.activeId, restorableMsgIds: store.restorableMsgIds, withFileHistory: store.withFileHistory, onSaved });
    return store;
  });
  await wait(50);
  expect(hook.result.current.chatsReady).toBe(true);
  const store = () => hook.result.current;
  return {
    store,
    chat: (id: string) => store().chats.find((c) => c.id === id),
    /** A chat created here, as sendMessage does. */
    create: (chat: Chat) =>
      act(() => {
        store().hydratedRef.current.add(chat.id);
        store().setChats((cs) => [chat, ...cs]);
        store().setActiveId(chat.id);
      }),
    /** The reply `r` written a word at a time for `ms`. */
    write: async (id: string, ms: number) => {
      for (let t = 0; t < ms; t += 100) {
        act(() => store().patchMessage(id, "r", (m) => ({ ...m, content: `${m.content}${t % 1000 ? "." : " word"}` })));
        await wait(100);
      }
    },
    finish: (id: string) => act(() => store().patchMessage(id, "r", (m) => ({ ...m, content: `${m.content} END`, streaming: false }))),
    /** The process ends with no warning: nothing waiting is saved. */
    kill: () => {
      hook.unmount();
      live.clearLiveMessages();
      sync.setSyncedTranscript("s1", undefined);
    },
  };
}
type App = Awaited<ReturnType<typeof start>>;

const open = async (app: App, id: string) => {
  act(() => app.store().setActiveId(id));
  await act(async () => {
    const whole = app.store().ensureHydrated(id);
    await vi.advanceTimersByTimeAsync(50);
    await whole;
  });
};
const textOf = (messages: { id: string; content: string }[] | undefined, id = "r") => messages?.find((m) => m.id === id)?.content ?? "";
const copyOf = (id: string) => (JSON.parse(disk.chats.get(id) ?? '{"messages":[]}') as { messages: ChatMessage[] }).messages;
const replying = (workspace: string | null): Chat => ({
  id: "s1", title: "Session", workspace,
  messages: [said("m1", 1), { id: "r", role: "assistant", content: "", createdAt: 2, streaming: true } as ChatMessage],
});

describe("the app going away in the middle of a reply", () => {
  it("leaves the session at most a few seconds behind, and it opens from there", async () => {
    const app = await start();
    app.create(replying(WS));
    await app.write("s1", 14_000);
    const shown = textOf(app.store().liveChatsRef.current[0].messages);
    app.kill();
    const saved = textOf(disk.messages("s1"));
    expect(shown.startsWith(saved)).toBe(true);
    // A save every 5 s at most, of a state up to a second old.
    expect(shown.length - saved.length).toBeLessThan(90);
    // The chat's own copy goes less often while the reply is written.
    expect(textOf(copyOf("s1")).length).toBeLessThan(saved.length);

    const again = await start();
    await open(again, "s1");
    expect(again.chat("s1")?.messages.map((m) => [m.id, m.content, !!m.streaming])).toEqual([["m1", "m1", false], ["r", saved, false]]);
    expect(disk.text("s1")).not.toContain("streaming");
  });

  it("loses nothing of it when the window is closed instead", async () => {
    const app = await start();
    app.create(replying(WS));
    await app.write("s1", 7_300);
    const shown = textOf(app.store().liveChatsRef.current[0].messages);
    await act(async () => {
      const closed = finishBeforeClose();
      await vi.advanceTimersByTimeAsync(200);
      await closed;
    });
    app.kill();
    expect([textOf(disk.messages("s1")), textOf(copyOf("s1"))].some((t) => t === shown)).toBe(true);
    const again = await start();
    await open(again, "s1");
    expect(textOf(again.chat("s1")?.messages)).toBe(shown);
    await wait(6000);
    expect(textOf(disk.messages("s1"))).toBe(shown);
  });

  it("waits for a save already on its way before the window closes", async () => {
    const app = await start();
    app.create({ ...replying(WS), messages: [said("m1", 1)] });
    const go = disk.hold("nyxs_session_write_transcript");
    await wait(1000);
    const closed = vi.fn();
    const closing = finishBeforeClose().then(closed);
    await wait(500);
    expect(closed).not.toHaveBeenCalled();
    go();
    await wait(50);
    await closing;
    expect(disk.messages("s1").map((m) => m.id)).toEqual(["m1"]);
  });
});

describe("the chat's own copy", () => {
  it("brings back what the session couldn't save", async () => {
    const app = await start();
    app.create(replying(WS));
    await app.write("s1", 3000);
    // A locked folder, or a remote machine that went off.
    disk.failing.add("nyxs_session_write_transcript").add("nyxs_session_write_tail");
    await app.write("s1", 3000);
    app.finish("s1");
    const whole = textOf(app.store().liveChatsRef.current[0].messages);
    await wait(2000);
    app.kill();
    expect(textOf(disk.messages("s1"))).not.toContain("END");
    expect(textOf(copyOf("s1"))).toBe(whole);

    disk.failing.clear();
    const again = await start();
    await open(again, "s1");
    await wait(2000);
    expect(textOf(again.chat("s1")?.messages)).toBe(whole);
    expect(textOf(disk.messages("s1"))).toBe(whole);
  });

  it("goes on being saved during a long reply the session can't save", async () => {
    const app = await start();
    app.create(replying("ssh://box/app"));
    await wait(1000);
    disk.failing.add("nyxs_session_write_transcript").add("nyxs_session_write_tail");
    await app.write("s1", 40_000);
    const shown = textOf(app.store().liveChatsRef.current[0].messages);
    app.kill();
    expect(shown.length - textOf(copyOf("s1")).length).toBeLessThan(220);
  });

  it("is the only one a chat without a folder has", async () => {
    saveWorkspace(null as never);
    const app = await start();
    app.create(replying(null));
    await app.write("s1", 40_000);
    const shown = textOf(app.store().liveChatsRef.current[0].messages);
    app.kill();
    expect(disk.transcripts.size).toBe(0);
    const kept = textOf(copyOf("s1"));
    expect(shown.length - kept.length).toBeLessThan(220);
    const again = await start();
    await open(again, "s1");
    expect(textOf(again.chat("s1")?.messages)).toBe(kept);
  });

  it("opens a session at once, without writing either file", async () => {
    const app = await start();
    app.create({ ...replying(WS), messages: [said("m1", 1), said("m2", 2)] });
    await wait(10_000);
    app.kill();
    const { mtime } = disk.transcripts.get("s1")!;
    disk.writes = [];
    const again = await start();
    await open(again, "s1");
    await wait(10_000);
    expect(again.chat("s1")?.messages).toHaveLength(2);
    expect(disk.transcripts.get("s1")!.mtime).toBe(mtime);
    expect(disk.writes.filter((w) => !w.startsWith("chat"))).toEqual([]);
  });
});

describe("a session shown with only its end read", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `m${i + 1}`);

  it("isn't written until the rest is in, not even on closing, and then keeps what changed meanwhile", async () => {
    disk.put("long", ids.map((id, i) => `${JSON.stringify(said(id, i + 1))}\n`).join(""));
    disk.metas.set("long", JSON.stringify({ title: "Long", createdAt: 1, model: "old" }));
    disk.pageLines = 4;
    const whole = disk.text("long");
    const app = await start();
    const go = disk.hold("nyxs_session_read_before");
    let opened: Promise<boolean> = Promise.resolve(false);
    act(() => { opened = app.store().openSession(WS, "long"); });
    await wait(50);
    expect(app.chat("long")?.messages.map((m) => m.id)).toEqual(ids.slice(-4));

    act(() => app.store().setChats((cs) => cs.map((c) => (c.id === "long" ? { ...c, model: "new" } : c))));
    await wait(12_000);
    await act(async () => {
      const closed = finishBeforeClose();
      await vi.advanceTimersByTimeAsync(4000);
      await closed;
    });
    // Not even asked for: the backend's check of the version it comes from is a second net.
    expect(disk.asked.filter((c) => /write_|save_chat /.test(c) && c.endsWith(" long"))).toEqual([]);
    expect(disk.text("long")).toBe(whole);

    await act(async () => {
      go();
      await vi.advanceTimersByTimeAsync(50);
      expect(await opened).toBe(true);
    });
    await wait(2000);
    expect(disk.text("long")).toBe(whole);
    expect(JSON.parse(disk.metas.get("long")!)).toMatchObject({ title: "Long", model: "new" });
    act(() => app.store().setChats((cs) => cs.map((c) => (c.id === "long" ? { ...c, messages: [...c.messages, said("m13", 13)] } : c))));
    await wait(2000);
    expect(disk.messages("long").map((m) => m.id)).toEqual([...ids, "m13"]);
  });
});
