import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { OLD_TOOL_IMAGE_NOTE, KEPT_TOOL_IMAGES } from "@/lib/toolImageHistory";
import { SessionDisk } from "./fixtures/sessionDisk";

/** What a session's files hold after each save, whatever the save sends to the backend: these must
 *  pass unchanged when the app sends less than the whole transcript. */

const backend = vi.hoisted(() => ({ invoke: null as ((cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => Promise<unknown>) | null }));
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => backend.invoke!(cmd, args, options) }));

const WS = "E:/repo";
const ID = "s1";
let disk: SessionDisk;

/** One Nyxs window: its own copy of every module, and the chat it has open. */
interface Window {
  storage: typeof import("@/lib/sessionStorage");
  sync: typeof import("@/lib/sessionSync");
  chat: Chat;
  save: () => Promise<void>;
  add: (...messages: ChatMessage[]) => Promise<void>;
  open: () => Promise<void>;
}

async function openWindow(): Promise<Window> {
  vi.resetModules();
  const storage = await import("@/lib/sessionStorage");
  const sync = await import("@/lib/sessionSync");
  const { mergeSessionCopies } = await import("@/lib/sessionMerge");
  let now = 100;
  const w: Window = {
    storage,
    sync,
    chat: { id: ID, title: "Session", workspace: WS, messages: [] },
    save: () => storage.saveSession(WS, w.chat, ++now),
    add: (...messages) => {
      w.chat = { ...w.chat, messages: [...w.chat.messages, ...messages] };
      return w.save();
    },
    open: async () => {
      const read = await storage.readSession(WS, ID);
      if (!read) throw new Error("no session");
      w.chat = { ...read, workspace: WS };
      sync.adoptReadSession(read);
    },
  };
  // As useChatStore puts in the chat what its transcript has that it doesn't.
  sync.setSessionMerger((id, saved, base) => {
    const after = mergeSessionCopies(w.chat, saved, base);
    if (after === w.chat) return;
    sync.noteMerged(id, w.chat.messages);
    w.chat = after;
    sync.mergeApplied(id);
  });
  return w;
}

const said = (id: string, content = id, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id, role: "user", content, createdAt: Number(id.replace(/\D/g, "")) || 1, ...extra }) as ChatMessage;
const picture = (letter: string, kb = 200) => ({ name: `${letter}.png`, mediaType: "image/png", dataUrl: `data:image/png;base64,${letter.repeat(kb * 1000)}` });
const screenshot = (id: string, letter: string): ChatMessage =>
  said(id, `looked ${id}`, {
    role: "assistant",
    responseMessages: [{ role: "tool", content: [{ type: "tool-result", toolCallId: id, toolName: "Computer", output: { type: "content", value: [{ type: "image-data", data: letter.repeat(500), mediaType: "image/jpeg" }] } }] }] as ChatMessage["responseMessages"],
  });

/** The transcript of these messages, worked out apart from the code that writes it. */
function transcriptOf(messages: ChatMessage[]): string {
  let shots = 0;
  const lines = messages
    .map((m) => structuredClone(m))
    .reverse()
    .map(({ streaming: _s, ...m }) => {
      for (const r of [...(m.responseMessages ?? [])].reverse() as { content: { output: { value: { type: string }[] } }[] }[]) {
        const value = r.content[0].output.value;
        if (value[0].type === "image-data" && ++shots > KEPT_TOOL_IMAGES) value[0] = { type: "text", text: OLD_TOOL_IMAGE_NOTE } as { type: string };
      }
      return `${JSON.stringify(m)}\n`;
    })
    .reverse();
  return lines.join("");
}

const ids = () => disk.messages(ID).map((m) => m.id);
const sha = (s: string | undefined) => s && `${s.length}:${s}`;

beforeAll(() => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
});

beforeEach(() => {
  disk = new SessionDisk();
  backend.invoke = disk.invoke;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("a saved transcript", () => {
  it("is the whole conversation, byte for byte, after every kind of change", async () => {
    const w = await openWindow();
    // The same changes on every run.
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const text = ["hola", "ñandú 日本 🦝", "two\nlines\r\n", "\u2028 \\ \" ⟦TOOL⟧", "\ud83e alone", ""];
    let n = 0;
    for (let step = 0; step < 150; step++) {
      const list = w.chat.messages;
      const at = list.length ? rnd(list.length) : 0;
      const last = list.at(-1);
      let next: ChatMessage[];
      switch (list.length ? rnd(9) : 0) {
        case 0:
        case 1:
          next = [...list, said(`m${++n}`, text[rnd(text.length)])];
          break;
        case 2:
          next = [...list, said(`m${++n}`, "", { role: "assistant", streaming: true })];
          break;
        // A reply being written, then finished with what the model keeps of it.
        case 3:
        case 4:
          next = [...list.slice(0, -1), { ...last!, content: last!.content + text[rnd(text.length)], streaming: true }];
          break;
        case 5:
          next = [...list.slice(0, -1), { ...last!, streaming: false, usage: { inputTokens: 1, outputTokens: 2, readTokens: 3, creationTokens: 4 } }];
          break;
        case 6:
          next = [...list, screenshot(`m${++n}`, String.fromCharCode(65 + (n % 26)))];
          break;
        // A rewind, and a change in the middle (a highlight, a message taken out).
        case 7:
          next = list.slice(0, at + 1);
          break;
        default:
          next = rnd(2) ? list.filter((_, i) => i !== at) : list.map((m, i) => (i === at ? { ...m, content: text[rnd(text.length)] } : m));
      }
      w.chat = { ...w.chat, messages: next };
      // The backend lets go of it now and then: the next save goes whole.
      if (step % 17 === 0) disk.kept.clear();
      await w.save();
      expect(sha(disk.text(ID))).toBe(sha(transcriptOf(next)));
    }
    expect(n).toBeGreaterThan(30);
    const asked = (cmd: string) => disk.asked.filter((c) => c === `${cmd} ${ID}`).length;
    expect(asked("nyxs_session_write_tail")).toBeGreaterThan(100);
    expect(asked("nyxs_session_write_transcript")).toBeGreaterThan(5);
  });

  it("keeps its time when nothing changed, so the session stays where it is in Recents", async () => {
    const w = await openWindow();
    await w.add(said("m1"), said("m2"));
    const before = disk.transcripts.get(ID)!.mtime;
    await w.save();
    w.chat = { ...w.chat, title: "Another title", messages: w.chat.messages.map((m) => ({ ...m, streaming: false })) };
    await w.save();
    expect(disk.transcripts.get(ID)!.mtime).toBe(before);
    expect(JSON.parse(disk.metas.get(ID)!)).toMatchObject({ title: "Another title" });
  });

  it("stays as it was when it can't be written, and takes it all on the next save", async () => {
    const w = await openWindow();
    await w.add(said("m1"));
    const meta = disk.metas.get(ID);
    disk.failing.add("nyxs_session_write_transcript").add("nyxs_session_write_tail");
    await expect(w.add(said("m2"))).rejects.toThrow("no space left");
    expect(ids()).toEqual(["m1"]);
    expect(disk.metas.get(ID)).toBe(meta);
    disk.failing.clear();
    await w.add(said("m3"));
    expect(ids()).toEqual(["m1", "m2", "m3"]);
  });
});

describe("what a save sends", () => {
  const pictures = [picture("A"), picture("B")];
  const replying = async (w: Window) => {
    await w.add(said("m1", "look", { images: pictures as never }), said("r2", "", { role: "assistant", streaming: true }));
    disk.sent = [];
    disk.asked = [];
  };
  const write = (w: Window, text: string) => {
    w.chat = { ...w.chat, messages: w.chat.messages.map((m) => (m.id === "r2" ? { ...m, content: text } : m)) };
    return w.save();
  };

  it("is only the reply being written, not the pictures before it", async () => {
    const w = await openWindow();
    await replying(w);
    for (const text of ["One", "One two", "One two three"]) await write(w, text);
    await w.save();
    expect(disk.sent).toHaveLength(4);
    expect(Math.max(...disk.sent)).toBeLessThan(200);
    // The last one had nothing new.
    expect(disk.sent[3]).toBe(0);
    expect(disk.text(ID)).toBe(transcriptOf(w.chat.messages));
  });

  it("is the whole transcript once when the backend no longer has what goes before", async () => {
    const w = await openWindow();
    await replying(w);
    disk.kept.clear();
    await write(w, "One");
    await write(w, "One two");
    expect(disk.sent.map((n) => n > 1000)).toEqual([false, true, false]);
    expect(disk.text(ID)).toBe(transcriptOf(w.chat.messages));
  });

  it("is the whole transcript when sending its end fails", async () => {
    const w = await openWindow();
    await replying(w);
    disk.failing.add("nyxs_session_write_tail");
    await write(w, "One");
    expect(disk.text(ID)).toBe(transcriptOf(w.chat.messages));
  });

  it("is the whole transcript from a window that only read it, and after another one's save", async () => {
    const a = await openWindow();
    // With a broken line and a message saved twice: what's read isn't line for line what's there.
    disk.put(ID, [JSON.stringify(said("m1")), "{broken", JSON.stringify(said("m2", "old")), JSON.stringify(said("m2"))].map((l) => `${l}\n`).join(""));
    await a.open();
    await a.add(said("m3"));
    expect(disk.asked.filter((c) => c.includes("_write_t"))).toEqual([`nyxs_session_write_transcript ${ID}`]);
    expect(disk.text(ID)).toBe(transcriptOf(a.chat.messages));
    const b = await openWindow();
    await b.open();
    await b.add(said("b4"));
    await a.add(said("a5"));
    expect(ids().sort()).toEqual(["a5", "b4", "m1", "m2", "m3"]);
  });

  it("is the whole transcript from a chat never compared with the one on disk, which is merged", async () => {
    const a = await openWindow();
    await a.add(said("m1"), said("m2"));
    const b = await openWindow();
    b.chat = { ...b.chat, messages: [said("m1"), said("b3")] };
    await b.save();
    expect(disk.asked.some((c) => c.startsWith("nyxs_session_write_tail"))).toBe(false);
    expect(ids().sort()).toEqual(["b3", "m1", "m2"]);
  });

  it("is always the whole transcript for a project on another machine", async () => {
    const w = await openWindow();
    const remote = "ssh://box/app";
    const chat = { ...w.chat, workspace: remote, messages: [said("m1"), said("m2")] };
    await w.storage.saveSession(remote, chat, 1);
    await w.storage.saveSession(remote, { ...chat, messages: [...chat.messages, said("m3")] }, 2);
    expect(disk.asked.filter((c) => c.includes("_write_t"))).toEqual(Array(2).fill(`nyxs_session_write_transcript ${ID}`));
    expect(ids()).toEqual(["m1", "m2", "m3"]);
  });
});

describe("a save cut short by a crash", () => {
  it("costs only the line it was writing, and the next save leaves no trace of it", async () => {
    const first = await openWindow();
    await first.add(said("m1"), said("m2"));
    // Nyxs closes halfway through adding a message.
    disk.put(ID, disk.text(ID)! + JSON.stringify(said("m3", "never whole")).slice(0, 30));
    const next = await openWindow();
    await next.open();
    expect(next.chat.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    await next.add(said("m4"));
    // Reads every line: none is broken, nor joined to the one cut.
    expect(ids()).toEqual(["m1", "m2", "m4"]);
  });

  it("gets its message back from a window that still has it", async () => {
    const w = await openWindow();
    await w.add(said("m1"), said("m2"));
    disk.put(ID, `${JSON.stringify(said("m1"))}\n${JSON.stringify(said("m2")).slice(0, 12)}`);
    await w.add(said("m3"));
    expect(ids()).toEqual(["m1", "m2", "m3"]);
  });
});

describe("two windows on one session", () => {
  it("lose no message of either when both keep saving at once", async () => {
    const a = await openWindow();
    await a.add(said("m1", "start", { images: [picture("A", 5) as never] }));
    const b = await openWindow();
    await b.open();
    for (let i = 0; i < 12; i++) {
      await Promise.all([a.add(said(`a${10 + i * 2}`)), b.add(said(`b${11 + i * 2}`))]);
    }
    await a.storage.pullSession(WS, ID);
    await b.storage.pullSession(WS, ID);
    const all = ["m1", ...Array.from({ length: 12 }, (_, i) => [`a${10 + i * 2}`, `b${11 + i * 2}`]).flat()].sort();
    expect(ids().sort()).toEqual(all);
    for (const w of [a, b]) expect(w.chat.messages.map((m) => m.id).sort()).toEqual(all);
    expect(disk.text(ID)!.split("A".repeat(5000)).length - 1).toBe(1);
  });

  it("merge also a message one of them is still writing", async () => {
    const a = await openWindow();
    await a.add(said("m1"), said("r2", "Thin", { role: "assistant", streaming: true }));
    const b = await openWindow();
    await b.open();
    await b.add(said("m3"));
    a.chat = { ...a.chat, messages: a.chat.messages.map((m) => (m.id === "r2" ? { ...m, content: "Thinking done" } : m)) };
    await a.save();
    expect(disk.messages(ID).map((m) => [m.id, m.content])).toEqual([["m1", "m1"], ["r2", "Thinking done"], ["m3", "m3"]]);
  });
});

describe("a session deleted around a save", () => {
  it("stays deleted when the delete comes while the save is being written", async () => {
    const w = await openWindow();
    await w.add(said("m1"));
    const go = disk.hold("nyxs_session_write_tail");
    const saving = w.add(said("m2"));
    const deleting = w.storage.deleteSession(WS, ID);
    const late = w.add(said("m3"));
    go();
    await Promise.all([saving, deleting, late]);
    await w.save();
    expect([disk.text(ID), disk.metas.get(ID)]).toEqual([undefined, undefined]);
    expect(disk.writes.at(-1)).toBe(`delete ${ID}`);
    expect(await w.storage.listSessions(WS)).toEqual([]);
  });

  it("stays deleted when another window deleted it between the save's two files", async () => {
    const w = await openWindow();
    await w.add(said("m1"));
    const other = await openWindow();
    const go = disk.hold("nyxs_session_write_meta");
    const saving = w.add(said("m2"));
    await other.storage.deleteSession(WS, ID);
    go();
    await saving;
    // This window doesn't know, and goes on saving.
    await w.add(said("m3"));
    expect([disk.text(ID), disk.metas.get(ID)]).toEqual([undefined, undefined]);
  });

  it("comes back whole when the user undoes it, and goes on from there", async () => {
    const w = await openWindow();
    await w.add(said("m1", "look", { images: [picture("Q") as never] }), said("m2"));
    const before = { transcript: disk.text(ID), meta: disk.metas.get(ID) };
    const deleted = w.chat;
    await w.storage.deleteSession(WS, ID);
    const go = disk.hold("nyxs_session_restore");
    const restoring = w.storage.restoreSession(WS, ID);
    // The last save of the turn the delete stopped, without its first message.
    await w.storage.saveSession(WS, { ...deleted, messages: deleted.messages.slice(1) }, 999);
    go();
    expect(await restoring).toBe(true);
    expect(sha(disk.text(ID))).toBe(sha(before.transcript));
    expect(disk.metas.get(ID)).toBe(before.meta);
    await w.open();
    await w.add(said("m3"));
    expect(ids()).toEqual(["m1", "m2", "m3"]);
    expect(await w.storage.restoreSession(WS, ID)).toBe(false);
  });
});

describe("pasted pictures", () => {
  it("come back as they were after many saves of the reply that follows them", async () => {
    const w = await openWindow();
    const pictures = [picture("A"), picture("B"), picture("C")];
    await w.add(said("m1", "look", { images: pictures as never }), said("r2", "", { role: "assistant", streaming: true }));
    for (let i = 0; i < 10; i++) {
      w.chat = { ...w.chat, messages: w.chat.messages.map((m) => (m.id === "r2" ? { ...m, content: `${m.content}more ` } : m)) };
      await w.save();
    }
    const next = await openWindow();
    await next.open();
    expect(next.chat.messages[0].images).toEqual(pictures);
    expect(next.chat.messages[1].content).toBe("more ".repeat(10));
    await next.add(said("m3"));
    for (const p of pictures) expect(disk.text(ID)!.split(p.dataUrl).length - 1).toBe(1);
  });

  it("and any field this version doesn't know are written back as read", async () => {
    // A session saved by a later Nyxs.
    const line = JSON.stringify({ id: "m1", role: "user", content: "look", images: [{ name: "a.png", mediaType: "image/png", ref: "abc123" }], laterField: { x: [1] } });
    disk.put(ID, `${line}\n`);
    const w = await openWindow();
    await w.open();
    await w.add(said("m2"));
    expect(disk.text(ID)!.split("\n")[0]).toBe(line);
  });
});

describe("a session read while only its end is in", () => {
  it("is read in pages into the same messages as whole", async () => {
    const w = await openWindow();
    const all = Array.from({ length: 23 }, (_, i) => said(`m${i + 1}`, `ñ ${i}`));
    await w.add(...all);
    disk.pageLines = 5;
    const tails: number[] = [];
    const read = await w.storage.readSession(WS, ID, (tail) => tails.push(tail.messages.length));
    expect(tails).toEqual([5]);
    expect(read!.messages.map((m) => m.id)).toEqual(all.map((m) => m.id));
  });
});
