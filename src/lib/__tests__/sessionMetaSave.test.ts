import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import type { SerializedFileHistory } from "@/lib/fileHistory";
import { SessionDisk } from "./fixtures/sessionDisk";

/** A session's meta is saved with every save of its chat, every second while a reply runs: its file
 *  history (most of a long session's meta) goes only when the file may not hold it already. */

const backend = vi.hoisted(() => ({ invoke: null as ((cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => Promise<unknown>) | null }));
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args?: Record<string, unknown>, options?: { headers?: unknown }) => backend.invoke!(cmd, args, options) }));

const WS = "E:/repo";
const ID = "s1";
let disk: SessionDisk;

const snapshot = (n: number) => ({
  messageId: `m${n}`,
  trackedFileBackups: { "E:/repo/a.ts": { backupFileName: `a@v${n}`, version: n }, "E:/repo/big.ts": { backupFileName: "x".repeat(5000), version: 1 } },
  timestamp: n,
});
/** As `serializeFileHistory` gives it on every save: the same snapshots, the files in a new array. */
const serialized = (snapshots: SerializedFileHistory["snapshots"]): SerializedFileHistory => ({
  snapshots,
  trackedFiles: ["E:/repo/a.ts", "E:/repo/big.ts"],
  snapshotSequence: snapshots.length,
});
const said = (id: string, content: string): ChatMessage => ({ id, role: "assistant", content, createdAt: 1 }) as ChatMessage;

async function openWindow() {
  vi.resetModules();
  return import("@/lib/sessionStorage");
}

const onDisk = () => JSON.parse(disk.metas.get(ID) ?? "{}") as { title?: string; fileHistory?: SerializedFileHistory; archived?: boolean };
const lastSent = () => disk.metaSent.at(-1)!;

beforeAll(() => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
});

beforeEach(() => {
  disk = new SessionDisk();
  backend.invoke = disk.invoke;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("a session's meta", () => {
  it("is saved without its file history while that stays the same, and keeps it", async () => {
    const storage = await openWindow();
    const history = [snapshot(1), snapshot(2)];
    let chat: Chat = { id: ID, title: "T", workspace: WS, messages: [said("m1", "a")], fileHistory: serialized(history) };
    await storage.saveSession(WS, chat, 1);
    expect(lastSent()).toBeGreaterThan(10_000);
    expect(onDisk().fileHistory).toEqual(serialized(history));
    // A reply being written: the same history, serialized again.
    for (let n = 2; n < 6; n++) {
      chat = { ...chat, messages: [said("m1", "a".repeat(n))], fileHistory: serialized(history) };
      await storage.saveSession(WS, chat, n);
      expect(lastSent()).toBeLessThan(1000);
      expect(onDisk().fileHistory).toEqual(serialized(history));
    }
    // An edit of the meta alone (a rename, an archive) leaves it too.
    await storage.renameSession(WS, ID, "Renamed");
    await storage.setSessionArchived(WS, ID, true, 5);
    expect(onDisk()).toMatchObject({ title: "Renamed", archived: true, fileHistory: serialized(history) });
    // A new snapshot goes.
    const grown = [...history, snapshot(3)];
    chat = { ...chat, title: "Renamed", fileHistory: serialized(grown) };
    await storage.saveSession(WS, chat, 9);
    expect(lastSent()).toBeGreaterThan(10_000);
    expect(onDisk().fileHistory).toEqual(serialized(grown));
    expect(onDisk().archived).toBe(true);
    // One without a history saves the meta without one, as it always did.
    await storage.saveSession(WS, { ...chat, fileHistory: undefined }, 10);
    expect(onDisk().fileHistory).toBeUndefined();
  });

  it("is sent whole over a version written elsewhere, and once after a session is read", async () => {
    const history = [snapshot(1)];
    const chat: Chat = { id: ID, title: "T", workspace: WS, messages: [said("m1", "a")], fileHistory: serialized(history) };
    const mine = await openWindow();
    await mine.saveSession(WS, chat, 1);
    // Another window writes its own history in between.
    const other = await openWindow();
    const theirs = [snapshot(7)];
    await other.saveSession(WS, { ...chat, fileHistory: serialized(theirs) }, 2);
    expect(onDisk().fileHistory).toEqual(serialized(theirs));
    // This one doesn't know what's there now: it writes its own, as before.
    await mine.saveSession(WS, { ...chat, fileHistory: serialized(history) }, 3);
    expect(lastSent()).toBeGreaterThan(5000);
    expect(onDisk().fileHistory).toEqual(serialized(history));
    // A window that opens the session reads the history with it, and doesn't send it back.
    const reader = await openWindow();
    const read = (await reader.readSession(WS, ID))!;
    await reader.saveSession(WS, { ...read, workspace: WS, fileHistory: serialized(read.fileHistory!.snapshots) }, 4);
    expect(lastSent()).toBeLessThan(1000);
    expect(onDisk().fileHistory).toEqual(serialized(history));
  });

  it("is never written again once the session is deleted", async () => {
    const storage = await openWindow();
    const chat: Chat = { id: ID, title: "T", workspace: WS, messages: [said("m1", "a")], fileHistory: serialized([snapshot(1)]) };
    await storage.saveSession(WS, chat, 1);
    await storage.deleteSession(WS, ID);
    await storage.saveSession(WS, { ...chat, title: "late" }, 2);
    await storage.renameSession(WS, ID, "late");
    expect(disk.metas.has(ID)).toBe(false);
  });
});

describe("a listing", () => {
  it("keeps the row of a session that didn't change, so the list compares by identity", async () => {
    const storage = await openWindow();
    const { sameSessionList } = await import("@/lib/useSessionList");
    disk.put("a", "{}\n");
    disk.put("b", "{}\n");
    disk.metas.set("a", JSON.stringify({ title: "A", createdAt: 1 }));
    disk.metas.set("b", JSON.stringify({ title: "B", createdAt: 1 }));
    const first = (await storage.listSessionsByState([WS])).active;
    const second = (await storage.listSessionsByState([WS])).active;
    expect(sameSessionList(first, second)).toBe(true);
    disk.metas.set("b", JSON.stringify({ title: "B2", createdAt: 1 }));
    const third = (await storage.listSessionsByState([WS])).active;
    expect(sameSessionList(second, third)).toBe(false);
    const a = (l: typeof first) => l.find((s) => s.id === "a");
    expect(a(third)).toBe(a(first));
    expect(third.find((s) => s.id === "b")).toMatchObject({ title: "B2", workspace: WS });
  });
});
