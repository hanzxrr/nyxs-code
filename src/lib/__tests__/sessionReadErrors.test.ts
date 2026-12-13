import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/chatStore";

const fake = vi.hoisted(() => ({
  transcript: "",
  meta: "",
  /** `nyxs_session_read` reports a file another process holds open. */
  readFails: false,
  /** Where the session's files are. */
  dir: "C:/Users/me/.nyxs/projects/E--repo" as string | null,
  writes: [] as string[],
  /** What another window does between this one's read of the meta and its write. */
  beforeMetaWrite: null as (() => void) | null,
  /** The read commands asked for, in order. */
  reads: [] as string[],
  /** The transcript's pages by the cursor they end at (`tail` for the last one); none for a
   *  backend without paged reads. */
  pages: null as Record<string, { lines: string[]; start: number; len: number; mtime: number }> | null,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, a: { json?: string; expected?: string; content?: string; cursor?: number }) => {
    if (cmd === "nyxs_session_read_tail" || cmd === "nyxs_session_read_before") {
      fake.reads.push(cmd);
      const page = fake.pages?.[cmd === "nyxs_session_read_tail" ? "tail" : String(a.cursor)];
      if (!page) throw new Error("The session changed while it was read");
      return page;
    }
    if (cmd === "nyxs_session_read" || cmd === "nyxs_session_read_meta") {
      fake.reads.push(cmd);
      const transcript = cmd === "nyxs_session_read" ? fake.transcript : "";
      if (fake.readFails) {
        return { transcript: "", meta: "", error: "Couldn't read the session: The process cannot access the file (os error 32)", dir: fake.dir };
      }
      return { transcript, meta: fake.meta, error: null, dir: fake.dir };
    }
    if (cmd === "nyxs_session_write_meta") {
      fake.beforeMetaWrite?.();
      if (a.expected !== fake.meta) return false;
      fake.writes.push("meta");
      fake.meta = String(a.json);
      return true;
    }
    if (cmd === "nyxs_session_write_transcript") {
      fake.writes.push("transcript");
      fake.transcript = String(a.content);
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  },
}));

type Storage = typeof import("@/lib/sessionStorage");
let storage: Storage;

const META = JSON.stringify({ title: "PR", createdAt: 5, updatedAt: 6, archived: true, prs: [{ number: 7 }], prBranch: "feat/x" });
const chat: Chat = { id: "s1", title: "PR", messages: [{ id: "m1", role: "user", content: "hola" } as Chat["messages"][number]] };

beforeAll(async () => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  storage = await import("@/lib/sessionStorage");
});

beforeEach(() => {
  fake.transcript = "";
  fake.meta = "";
  fake.readFails = false;
  fake.dir = "C:/Users/me/.nyxs/projects/E--repo";
  fake.writes = [];
  fake.beforeMetaWrite = null;
  fake.reads = [];
  fake.pages = null;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("sessions that can't be read", () => {
  it("open as an error, not as an empty session", async () => {
    fake.transcript = '{"id":"m1","role":"user","content":"hola"}\n';
    fake.readFails = true;
    await expect(storage.readSession("E:/repo", "s1")).rejects.toBeTruthy();
    const { currentFileNotice, dismissFileNotice } = await import("@/lib/fileNotices");
    expect(currentFileNotice()).toEqual({ kind: "unreadableSession", folder: fake.dir });
    dismissFileNotice();
  });

  it("on another machine, say so without a folder to open", async () => {
    fake.readFails = true;
    fake.dir = null;
    await expect(storage.readSession("ssh://box/home/me/repo", "s1")).rejects.toBeTruthy();
    const { currentFileNotice, dismissFileNotice } = await import("@/lib/fileNotices");
    expect(currentFileNotice()).toEqual({ kind: "unreadableSession", folder: null });
    dismissFileNotice();
  });

  it("keep their meta when it can't be read while saving", async () => {
    fake.meta = META;
    fake.readFails = true;
    await storage.saveSession("E:/repo", chat, 100);
    expect(fake.writes).not.toContain("meta");
    expect(fake.meta).toBe(META);
  });

  it("keep their meta when it isn't valid JSON", async () => {
    const broken = META.slice(0, -1);
    fake.meta = broken;
    await storage.saveSession("E:/repo", chat, 100);
    expect(fake.writes).not.toContain("meta");
    expect(fake.meta).toBe(broken);
  });

  it("still save normally, keeping archived, PRs and createdAt", async () => {
    fake.meta = META;
    await storage.saveSession("E:/repo", chat, 100);
    const saved = JSON.parse(fake.meta) as Record<string, unknown>;
    expect(saved).toMatchObject({ archived: true, prs: [{ number: 7 }], prBranch: "feat/x", createdAt: 5, updatedAt: 100 });
  });

  it("keep what another window changed in the meta during a save", async () => {
    fake.meta = META;
    fake.beforeMetaWrite = () => {
      fake.beforeMetaWrite = null;
      fake.meta = JSON.stringify({ ...JSON.parse(META), archived: false, prs: [{ number: 8 }] });
    };
    await storage.saveSession("E:/repo", { ...chat, title: "Nuevo" }, 100);
    expect(JSON.parse(fake.meta)).toMatchObject({ title: "Nuevo", archived: false, prs: [{ number: 8 }], createdAt: 5 });
  });

  it("read only the meta to save it, not the whole transcript", async () => {
    fake.meta = META;
    fake.transcript = '{"id":"m1","role":"user","content":"hola"}\n';
    await storage.saveSession("E:/repo", chat, 100);
    await storage.renameSession("E:/repo", "s1", "Otro");
    expect(fake.reads).toEqual(["nyxs_session_read_meta", "nyxs_session_read_meta"]);
  });

  it("leave old screenshots out of the saved transcript", async () => {
    const jpeg = "J".repeat(1000);
    const turn = (n: number) =>
      ({
        id: `a${n}`,
        role: "assistant",
        content: "",
        responseMessages: [{ role: "tool", content: [{ type: "tool-result", toolCallId: `c${n}`, toolName: "Computer", output: { type: "content", value: [{ type: "image-data", data: jpeg, mediaType: "image/jpeg" }] } }] }],
      }) as Chat["messages"][number];
    await storage.saveSession("E:/repo", { ...chat, messages: [0, 1, 2, 3, 4].map(turn) }, 100);
    expect(fake.transcript.split(jpeg).length - 1).toBe(3);
  });

  it("start a meta for a session that has none", async () => {
    await storage.saveSession("E:/repo", chat, 100);
    expect(JSON.parse(fake.meta)).toMatchObject({ title: "PR", createdAt: 100 });
  });
});

describe("sessions read in pages", () => {
  const line = (n: number) => JSON.stringify({ id: `m${n}`, role: "user", content: String(n) });

  it("come back whole and in order, from the last page to the first", async () => {
    fake.meta = META;
    fake.pages = {
      tail: { lines: [line(3), line(4)], start: 20, len: 40, mtime: 1 },
      "20": { lines: [line(1), "{broken", line(2)], start: 5, len: 40, mtime: 1 },
      "5": { lines: [line(0)], start: 0, len: 40, mtime: 1 },
    };
    const read = await storage.readSession("E:/repo", "s1");
    expect(read?.messages.map((m) => m.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect(read?.title).toBe("PR");
    expect(fake.reads).not.toContain("nyxs_session_read");
  });

  it("are read whole when the file changes between pages", async () => {
    fake.meta = META;
    fake.transcript = [0, 1, 2].map(line).join("\n") + "\n";
    fake.pages = { tail: { lines: [line(2)], start: 10, len: 30, mtime: 1 } };
    const read = await storage.readSession("E:/repo", "s1");
    expect(read?.messages.map((m) => m.id)).toEqual(["m0", "m1", "m2"]);
    expect(fake.reads.at(-1)).toBe("nyxs_session_read");
  });
});
