import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { conversationSig, mergeSessionCopies } from "@/lib/sessionMerge";

const msg = (id: string, createdAt: number, content = id, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id, role: "user", content, createdAt, ...extra }) as ChatMessage;
const chat = (messages: ChatMessage[], extra: Partial<Chat> = {}): Chat => ({ id: "s1", title: "t", messages, ...extra });
const ids = (c: Chat) => c.messages.map((m) => m.id);

const A = msg("a", 1);
const B = msg("b", 2);
const base = conversationSig([A, B]);

describe("two copies of a session", () => {
  it("are one when they hold the same, whatever object holds it", () => {
    const local = chat([A, B]);
    expect(mergeSessionCopies(local, chat([{ ...A }, { ...B, streaming: false }]), undefined)).toBe(local);
  });

  it("take what another PC added, with its summary", () => {
    const local = chat([A, B], { workspace: "ssh://box/app", summary: "old", compactedUpTo: 1 });
    const merged = mergeSessionCopies(local, chat([A, B, msg("c", 3)], { title: "new", summary: "two", compactedUpTo: 2 }), base);
    expect(ids(merged)).toEqual(["a", "b", "c"]);
    expect(merged).toMatchObject({ title: "new", summary: "two", compactedUpTo: 2, workspace: "ssh://box/app" });
  });

  it("keep this PC's when the saved one hasn't moved", () => {
    const local = chat([A, B, msg("c", 3)]);
    expect(mergeSessionCopies(local, chat([A, B]), base)).toBe(local);
  });

  it("keep what was removed on purpose out, on either side", () => {
    const rewound = chat([A]);
    expect(mergeSessionCopies(rewound, chat([A, B]), base)).toBe(rewound);
    expect(ids(mergeSessionCopies(chat([A, B]), chat([A]), base))).toEqual(["a"]);
  });

  it("keep every message when both went on, each part together and in order of time", () => {
    const here = [msg("h1", 10), msg("h2", 30)];
    const there = [msg("t1", 5), msg("t2", 20)];
    for (const from of [base, undefined]) {
      const merged = mergeSessionCopies(chat([A, B, ...here]), chat([A, B, ...there]), from);
      expect(ids(merged)).toEqual(["a", "b", "t1", "t2", "h1", "h2"]);
      // Started here first: this PC's part goes first.
      expect(ids(mergeSessionCopies(chat([A, B, msg("h0", 3)]), chat([A, B, ...there]), from))).toEqual(["a", "b", "h0", "t1", "t2"]);
      // The same copies again, the merged one now here: nothing left to do.
      expect(mergeSessionCopies(merged, chat([A, B, ...there]), undefined)).toBe(merged);
    }
  });

  it("without a known base, take the longer one whole", () => {
    expect(ids(mergeSessionCopies(chat([A]), chat([A, B]), undefined))).toEqual(["a", "b"]);
    const local = chat([A, B]);
    expect(mergeSessionCopies(local, chat([A]), undefined)).toBe(local);
  });

  it("keep the whole reply of one saved halfway in the other, and one being written", () => {
    const half = msg("r", 3, "The ans", { role: "assistant" });
    const whole = msg("r", 3, "The answer", { role: "assistant" });
    expect(mergeSessionCopies(chat([A, half]), chat([A, whole]), undefined).messages[1].content).toBe("The answer");
    expect(mergeSessionCopies(chat([A, whole]), chat([A, half]), undefined).messages[1].content).toBe("The answer");
    const writing = { ...half, streaming: true };
    expect(mergeSessionCopies(chat([A, writing]), chat([A, whole, B]), undefined).messages[1]).toBe(writing);
  });

  it("drop a summary whose messages are no longer the first ones", () => {
    const local = chat([A, msg("h", 9), msg("i", 10)], { summary: "s", compactedUpTo: 3 });
    const merged = mergeSessionCopies(local, chat([A, msg("t", 5)]), undefined);
    expect(ids(merged)).toEqual(["a", "t", "h", "i"]);
    expect(merged).toMatchObject({ summary: "", compactedUpTo: 0 });
  });

  it("never empty a chat from an empty transcript", () => {
    const local = chat([A, B]);
    expect(mergeSessionCopies(local, chat([]), base)).toBe(local);
  });
});
