// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/chatStore";
import { savedChat } from "./fixtures/savedChat";

/** This PC's chat files and the machine's session, the way the backend answers for them. */
const disk = {
  index: "",
  chat: "",
  transcript: null as string | null,
  mtime: 1,
  meta: JSON.stringify({ title: "Session", createdAt: 1 }),
  offline: false,
  /** Holds the machine's answers back. */
  gate: null as Promise<void> | null,
  writes: 0,
};
const stamp = () => (disk.transcript === null ? null : { len: disk.transcript.length, mtime: disk.mtime });

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    if (cmd.startsWith("nyxs_session_")) {
      await disk.gate;
      if (disk.offline) throw new Error("Couldn't reach the remote machine");
    }
    switch (cmd) {
      case "nyxs_load_chat_index": return disk.index;
      case "nyxs_load_chat": return disk.chat;
      case "nyxs_save_chat_index": disk.index = String(args.json); return null;
      case "nyxs_save_chat": disk.chat = savedChat(args).json; return null;
      case "nyxs_session_read_meta": return { transcript: "", meta: disk.meta, ...(args.withStamp ? { stamp: stamp() } : {}) };
      case "nyxs_session_write_meta": disk.meta = String(args.json); return null;
      case "nyxs_session_read_tail":
        return { lines: (disk.transcript ?? "").split("\n").filter(Boolean), start: 0, len: 0, mtime: 0, ...stamp() };
      case "nyxs_session_write_transcript": {
        const now = stamp();
        const known = args.known as { len: number; mtime: number } | null;
        if (now && disk.transcript !== args.content && (known?.len !== now.len || known?.mtime !== now.mtime)) return { stamp: null, changedElsewhere: true };
        if (disk.transcript !== args.content) {
          disk.transcript = String(args.content);
          disk.mtime++;
          disk.writes++;
        }
        return { stamp: stamp(), changedElsewhere: false };
      }
      default: throw new Error(`unexpected command ${cmd}`);
    }
  }),
}));

const WS = "ssh://box/app";
const line = (id: string, createdAt: number) => JSON.stringify({ id, role: "user", content: id, createdAt });
const transcriptOf = (...lines: string[]) => lines.map((l) => `${l}\n`).join("");
const [A, B, C, D] = [line("a", 1), line("b", 2), line("c", 3), line("d", 4)];
const idsIn = (transcript: string | null) => (transcript ?? "").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { id: string }).id);

let useChatStore: typeof import("@/lib/useChatStore").useChatStore;
let useSessionAutosave: typeof import("@/lib/useSessionAutosave").useSessionAutosave;
let sync: typeof import("@/lib/sessionSync");
let storage: typeof import("@/lib/sessionStorage");
let saveWorkspace: typeof import("@/lib/workspace").saveWorkspace;
let conversationSig: typeof import("@/lib/sessionMerge").conversationSig;

/** This PC's copy, which comes from a transcript of `from` lines (none: from before it was noted). */
function saveHere(lines: string[], from?: string[]) {
  const synced = from && { len: transcriptOf(...from).length, mtime: 1, sig: conversationSig(from.map((l) => JSON.parse(l))) };
  disk.chat = `{"messages":[${lines.join(",")}]${synced ? `,"synced":${JSON.stringify(synced)}` : ""}}`;
}
/** Another PC saves the session. */
function saveThere(...lines: string[]) {
  disk.transcript = transcriptOf(...lines);
  disk.mtime += 10;
}

/** The store with the open chat's autosave, as App wires them. */
function open() {
  const onSaved = () => {};
  return renderHook(() => {
    const store = useChatStore();
    useSessionAutosave({ ready: store.chatsReady, chats: store.chats, activeId: store.activeId, restorableMsgIds: store.restorableMsgIds, withFileHistory: store.withFileHistory, onSaved });
    return store;
  });
}
type Opened = ReturnType<typeof open>["result"];
const shown = (r: Opened) => r.current.chats[0]?.messages.map((m) => m.id);
const add = (r: Opened, l: string) =>
  act(() => r.current.setChats((cs) => cs.map((c): Chat => ({ ...c, messages: [...c.messages, JSON.parse(l)] }))));
const pause = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

beforeAll(async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  ({ useChatStore } = await import("@/lib/useChatStore"));
  ({ useSessionAutosave } = await import("@/lib/useSessionAutosave"));
  ({ saveWorkspace } = await import("@/lib/workspace"));
  sync = await import("@/lib/sessionSync");
  storage = await import("@/lib/sessionStorage");
  ({ conversationSig } = await import("@/lib/sessionMerge"));
});

beforeEach(() => {
  saveWorkspace(WS);
  disk.index = JSON.stringify({ version: 2, activeId: null, chats: [{ id: "s1", title: "Session", workspace: WS }] });
  disk.transcript = transcriptOf(A, B);
  disk.mtime = 1;
  disk.offline = false;
  disk.gate = null;
  disk.writes = 0;
  sync.setSyncedTranscript("s1", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

// A chat left mounted would go on saving over the next test's.
afterEach(cleanup);

async function openChat(): Promise<Opened> {
  const { result } = open();
  await waitFor(() => expect(result.current.chatsReady).toBe(true));
  act(() => result.current.setActiveId("s1"));
  await act(() => result.current.ensureHydrated("s1").then(() => {}));
  return result;
}

describe("a session another PC went on with", () => {
  it("opens with its messages, and isn't written back as it was here", async () => {
    saveHere([A, B], [A, B]);
    saveThere(A, B, C);
    const r = await openChat();
    expect(shown(r)).toEqual(["a", "b", "c"]);
    await pause(1100);
    expect(disk.writes).toBe(0);
    expect(idsIn(disk.transcript)).toEqual(["a", "b", "c"]);
  });

  it("does too with a copy saved before its version was noted", async () => {
    saveHere([A, B]);
    saveThere(A, B, C);
    const r = await openChat();
    expect(shown(r)).toEqual(["a", "b", "c"]);
    await pause(1100);
    expect(disk.writes).toBe(0);
  });

  it("gets the turn that only this PC had", async () => {
    saveHere([A, B, C], [A, B]);
    const r = await openChat();
    expect(shown(r)).toEqual(["a", "b", "c"]);
    await waitFor(() => expect(idsIn(disk.transcript)).toEqual(["a", "b", "c"]), { timeout: 2500 });
  });

  it("ends up with both PCs' messages, here and there", async () => {
    saveHere([A, B, C], [A, B]);
    saveThere(A, B, D);
    const r = await openChat();
    expect(shown(r)).toEqual(["a", "b", "c", "d"]);
    await waitFor(() => expect(idsIn(disk.transcript)).toEqual(["a", "b", "c", "d"]), { timeout: 2500 });
  });

  it("opens from this PC's copy with the machine off, and is merged once it's back", async () => {
    saveHere([A, B], [A, B]);
    saveThere(A, B, C);
    disk.offline = true;
    const r = await openChat();
    expect(shown(r)).toEqual(["a", "b"]);
    disk.offline = false;
    add(r, D);
    await waitFor(() => expect(idsIn(disk.transcript)).toEqual(["a", "b", "c", "d"]), { timeout: 2500 });
    // The merged chat is drawn a moment after it's written.
    await waitFor(() => expect(shown(r)).toEqual(["a", "b", "c", "d"]));
  });

  it("is merged when it changes while open here, before a save goes over it", async () => {
    saveHere([A, B], [A, B]);
    const r = await openChat();
    saveThere(A, B, C);
    add(r, D);
    await waitFor(() => expect(idsIn(disk.transcript)).toEqual(["a", "b", "c", "d"]), { timeout: 2500 });
    // The merged chat is drawn a moment after it's written.
    await waitFor(() => expect(shown(r)).toEqual(["a", "b", "c", "d"]));
  });

  // Another PC on a remote project, or another Nyxs of this one on a local folder.
  it.each([WS, "E:/app"])("keeps them from a save of the chat as it still was, asked for after the merge (%s)", async (folder) => {
    disk.index = disk.index.replace(WS, folder);
    saveWorkspace(folder);
    saveHere([A, B], [A, B]);
    const r = await openChat();
    // A reply being written here: what's read of the chats is a copy with its text folded in.
    const reply = JSON.stringify({ id: "r", role: "assistant", content: "", createdAt: 5, streaming: true });
    add(r, reply);
    await waitFor(() => expect(idsIn(disk.transcript)).toEqual(["a", "b", "r"]), { timeout: 2500 });
    act(() => r.current.patchMessage("s1", "r", (m) => ({ ...m, content: "Wri" })));
    const state = r.current.chats[0];
    saveThere(A, B, C);
    await act(async () => {
      await storage.saveSession(folder, state, 5);
      expect(idsIn(disk.transcript)).toContain("c");
      // React hasn't applied the merge yet: the app's chat is still the one from before it.
      expect(r.current.chats[0]).toBe(state);
      await storage.saveSession(folder, state, 6);
      expect(idsIn(disk.transcript).sort()).toEqual(["a", "b", "c", "r"]);
      // Nor the one it has become since, with something added here.
      await storage.saveSession(folder, { ...state, messages: [...state.messages, JSON.parse(D)] }, 7);
      expect(idsIn(disk.transcript).sort()).toEqual(["a", "b", "c", "d", "r"]);
    });
    // Applied: a save is again the chat as it is here, also without what was removed from it.
    expect(sync.mergeUnapplied("s1")).toBe(false);
    expect(shown(r)).toContain("c");
    const now = r.current.chats[0];
    await act(() => storage.saveSession(folder, { ...now, messages: now.messages.filter((m) => m.id !== "b") }, 8));
    expect(idsIn(disk.transcript)).not.toContain("b");
  });

  it("keeps what the page saved before a reload, when its own copy here fell behind", async () => {
    disk.index = JSON.stringify({ ...JSON.parse(disk.index), activeId: "s1" });
    // The session is saved more often than the chat's file while a reply is written.
    saveHere([A, B], [A, B]);
    saveThere(A, B, C);
    let answer = () => {};
    disk.gate = new Promise<void>((r) => { answer = r; });
    const { result } = open();
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    const state = result.current.chats[0];
    const whole = result.current.ensureHydrated("s1");
    await act(async () => {
      answer();
      await whole;
      await storage.saveSession(WS, state, 5);
      expect(idsIn(disk.transcript)).toEqual(["a", "b", "c"]);
    });
    expect(shown(result)).toEqual(["a", "b", "c"]);
  });

  it("keeps them from a save asked for before the merge", async () => {
    saveHere([A, B], [A, B]);
    const r = await openChat();
    const before = r.current.chats[0];
    saveThere(A, B, C);
    await act(async () => {
      // Both wait in line with the chat as it was: the second one after the first one's merge.
      const one = storage.saveSession(WS, { ...before, messages: [...before.messages, JSON.parse(D)] }, 5);
      const two = storage.saveSession(WS, before, 6);
      await Promise.all([one, two]);
    });
    expect(idsIn(disk.transcript)).toEqual(["a", "b", "c", "d"]);
  });

  it("shows this PC's copy at once while a slow machine answers", async () => {
    disk.index = JSON.stringify({ ...JSON.parse(disk.index), activeId: "s1" });
    saveHere([A, B], [A, B]);
    saveThere(A, B, C);
    let answer = () => {};
    disk.gate = new Promise<void>((r) => { answer = r; });
    const { result } = open();
    await waitFor(() => expect(result.current.chatsReady).toBe(true));
    expect(shown(result)).toEqual(["a", "b"]);
    const whole = result.current.ensureHydrated("s1");
    await act(async () => {
      answer();
      expect((await whole).map((m) => m.id)).toEqual(["a", "b", "c"]);
    });
  });

  it("catches up when the user comes back to the window", async () => {
    saveHere([A, B], [A, B]);
    const r = await openChat();
    saveThere(A, B, C);
    const later = Date.now() + 60_000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    now.mockRestore();
    await waitFor(() => expect(shown(r)).toEqual(["a", "b", "c"]));
    expect(disk.writes).toBe(0);
  });

  it("notes in the chat's file the version it comes from", async () => {
    saveHere([A, B], [A, B]);
    const r = await openChat();
    add(r, C);
    await waitFor(() => {
      const saved = JSON.parse(disk.chat) as { messages: unknown[]; synced?: { len: number; mtime: number } };
      expect(saved.messages).toHaveLength(3);
      expect(saved.synced).toMatchObject({ len: disk.transcript!.length, mtime: disk.mtime });
    }, { timeout: 6000 });
  }, 10_000);
});
