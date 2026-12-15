import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/notify", () => ({ notifyQuestion: vi.fn(async () => undefined) }));
vi.mock("@/lib/sessionLanguage", () => ({ checkSessionLanguage: vi.fn(async () => undefined) }));

import { notifyQuestion } from "@/lib/notify";
import { setSessionBridge, type SessionBridge } from "@/lib/sessionBridge";
import { setChatModeResolver } from "@/lib/chatModes";
import { createFileActivityLog } from "@/lib/fileActivity";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { checkPermission } from "@/lib/permissions";
import type { TurnInbox } from "@/lib/turnInbox";
import { resetRoomsForTests, roomKey, roomMessages, ROOM_APP, ROOM_USER, setRoomAgreement } from "../roomStore";
import { mentionsIn, postAsUser, postToRoom, resetRoomPostForTests, roomRefusal, tellSameFile } from "../roomPost";
import { GATHER_MS, resetRoomMailForTests, roomMailArrived, roomMailForToolResult, roomTurnEnded, roomTurnStarted, WAKE_MS, withMailTogether, withRoomMail, writingNow } from "../roomMail";
import { ROOM_POST_TOOL, ROOM_READ_TOOL } from "../roomTools";

const WS = "E:\\proj";
const sessions = [
  { id: "mcp", title: "MCP", working: true, modifiedAt: Date.now() },
  { id: "mono", title: "Monoliths", working: true, modifiedAt: Date.now() },
  { id: "menus", title: "Menus", working: false, modifiedAt: Date.now() },
  { id: "old", title: "Old one", working: false, modifiedAt: 0 },
];
let working: Set<string>;
const send = vi.fn(async (..._args: unknown[]) => "sent" as const);

const base: TurnInbox = { take: () => [], consumed: () => undefined, onArrive: () => () => undefined, onHurry: () => () => undefined };
const say = (from: string, text: string, mentions: string[], more: { needsReply?: boolean; replyTo?: string; agreement?: boolean } = {}) =>
  postToRoom(WS, { from, fromTitle: from, text, mentions, needsReply: false, ...more });

beforeEach(() => {
  vi.useFakeTimers();
  resetRoomsForTests();
  resetRoomMailForTests();
  resetRoomPostForTests();
  send.mockClear();
  vi.mocked(notifyQuestion).mockClear();
  working = new Set(["mcp", "mono"]);
  setSessionBridge({
    members: () => sessions.map((s) => ({ ...s, working: working.has(s.id) })),
    reach: (id: string) => (working.has(id) ? "working" : "idle"),
    workspaceOf: () => WS,
    send,
  } as unknown as SessionBridge);
});
afterEach(() => {
  vi.useRealTimers();
  setSessionBridge(null);
  setChatModeResolver(null);
});

describe("a session at work", () => {
  it("gets everything that is for it in one mail, and nothing else", async () => {
    const inbox = withRoomMail(base, "mcp", WS);
    const arrived = vi.fn();
    inbox.onArrive(arrived);
    await say("menus", "I'm done with the menus", []);
    expect(arrived).not.toHaveBeenCalled();
    expect(inbox.take()).toEqual([]);

    const ask = await say("mono", "Anything left in App.tsx?", ["mcp"], { needsReply: true });
    const tell = await say("menus", "The tests can run", ["mcp"]);
    vi.advanceTimersByTime(GATHER_MS);
    expect(arrived).toHaveBeenCalledTimes(1);
    const mail = inbox.take();
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain(`[${ask.id}] The session "mono" (mono) asks:\nAnything left in App.tsx?`);
    expect(mail[0].text).toContain(`[${tell.id}] The session "menus" (menus) says:\nThe tests can run`);
    expect(mail[0].text).not.toContain("done with the menus");
    // Taken once, even before the agent confirms it.
    expect(inbox.take()).toEqual([]);

    const card = roomMailArrived(mail[0]);
    expect(card?.roomMail?.map((m) => m.text)).toEqual(["Anything left in App.tsx?", "The tests can run"]);
    expect(roomMessages(WS).map((m) => m.readBy)).toEqual([[], ["mcp"], ["mcp"]]);
    vi.advanceTimersByTime(WAKE_MS * 2);
    expect(send).not.toHaveBeenCalled();
  });

  it("starts again after its turn on a question it never got, unless the user stopped it", async () => {
    const inbox = withRoomMail(base, "mcp", WS);
    await say("mono", "Anything left?", ["mcp"], { needsReply: true });
    inbox.take();
    working.delete("mcp");
    roomTurnEnded("mcp", WS, false);
    vi.advanceTimersByTime(WAKE_MS);
    expect(send).not.toHaveBeenCalled();
    roomTurnEnded("mcp", WS, true);
    vi.advanceTimersByTime(WAKE_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is told once who else works in the project", async () => {
    const note = await roomTurnStarted("mcp", WS, false);
    expect(note).toContain('"Monoliths" (mono)');
    expect(note).not.toContain("Menus");
    expect(await roomTurnStarted("mcp", WS, false)).toBeUndefined();
  });

  it("gets it with a tool's result when its agent can't be written to", async () => {
    await say("mono", "Anything left?", ["mcp"], { needsReply: true });
    expect(roomMailForToolResult("mcp")).toBeNull();
    await roomTurnStarted("mcp", WS, true);
    expect(roomMailForToolResult("mcp")).toContain("Anything left?");
    expect(roomMailForToolResult("mcp")).toBeNull();
  });
});

describe("an idle session", () => {
  it("starts one turn for the questions that come together, and none for news", async () => {
    await say("mono", "FYI, App.tsx moved", ["menus"]);
    vi.advanceTimersByTime(WAKE_MS * 2);
    expect(send).not.toHaveBeenCalled();
    await say("mono", "Can you check the menus?", ["menus"], { needsReply: true });
    vi.advanceTimersByTime(WAKE_MS / 2);
    await say("mcp", "And the dialogs?", ["menus"], { needsReply: true });
    vi.advanceTimersByTime(WAKE_MS);
    expect(send).toHaveBeenCalledTimes(1);
    const [from, to, text] = send.mock.calls[0];
    expect([from, to]).toEqual([undefined, "menus"]);
    for (const part of ["App.tsx moved", "check the menus", "the dialogs"]) expect(text).toContain(part);
    await vi.waitFor(() => expect(roomMessages(WS).every((m) => m.readBy.includes("menus"))).toBe(true));
  });
});

describe("agreements", () => {
  it("reach every session once, and the ones that knew hear when they end", async () => {
    const rule = await say(ROOM_USER, "No commits until I say so", [], { agreement: true });
    const inbox = withRoomMail(base, "mcp", WS);
    const mail = inbox.take();
    expect(mail[0].text).toContain("No commits until I say so");
    roomMailArrived(mail[0]);
    expect(inbox.take()).toEqual([]);
    await setRoomAgreement(WS, rule.id, false);
    expect(inbox.take()[0].text).toContain("No longer in force");
    expect(withRoomMail(base, "mono", WS).take()).toEqual([]);
  });

  it("stop reaching the others once the session that made them is gone or has long stopped", async () => {
    await say("menus", "Menus: only menus.tsx", [], { agreement: true });
    await say("old", "Old one pushes at the end", [], { agreement: true });
    await say("gone", "Gone one owns sessions.rs", [], { agreement: true });
    const mail = withRoomMail(base, "mcp", WS).take();
    expect(mail[0].text).toContain("Menus: only menus.tsx");
    expect(mail[0].text).not.toContain("Old one pushes");
    expect(mail[0].text).not.toContain("Gone one owns");
  });

  it("show in the chat as agreements, not as something written to the session", async () => {
    await say(ROOM_USER, "No commits", [], { agreement: true });
    const card = roomMailArrived(withRoomMail(base, "mcp", WS).take()[0]);
    expect(card?.roomMail).toEqual([expect.objectContaining({ text: "No commits", kind: "agreement" })]);
  });
});

describe("the user", () => {
  it("mentions by name, and everyone means the sessions in use", async () => {
    const all = getTranslations(getLanguage()).room.everyone;
    expect((await postAsUser(WS, "@menus look at this")).to).toEqual(["menus"]);
    expect((await postAsUser(WS, `@${all} no commits`)).to.sort()).toEqual(["mcp", "menus", "mono"]);
    expect(await postAsUser(WS, "just a note")).toMatchObject({ to: [], needsReply: false });
  });

  it("is notified when a session writes to them", async () => {
    await say("mcp", "Which one do you prefer?", [ROOM_USER], { needsReply: true });
    expect(notifyQuestion).toHaveBeenCalledWith("Which one do you prefer?", "mcp");
  });

  it("finds the longest name, and no mention inside a word", () => {
    const names = [{ id: "a", title: "Menus" }, { id: "b", title: "Menus and colours" }];
    expect(mentionsIn("@Menus and colours, go", names, "all").ids).toEqual(["b"]);
    expect(mentionsIn("mail@Menus and @Menusx", names, "all")).toMatchObject({ ids: [], everyone: false });
  });
});

describe("room_post", () => {
  it("answers several at once and says when each one gets it", async () => {
    const q = await say("menus", "Which radius?", ["mcp"], { needsReply: true });
    const out = await ROOM_POST_TOOL.run({ messages: [{ text: "8px", reply_to: `[${q.id}]` }, { text: "I take App.tsx", mention: ["mono"] }] }, { chat: "mcp" });
    expect(roomMessages(WS).slice(1).map((m) => [m.from, m.to, m.replyTo])).toEqual([["mcp", ["menus"], q.id], ["mcp", ["mono"], undefined]]);
    expect(out).toContain("menus is idle: it gets it in its next turn");
    expect(out).toContain("mono gets it at its next pause");
  });

  it("shows names where the agent wrote ids", async () => {
    await ROOM_POST_TOOL.run({ messages: [{ text: "@user Which colour? I told @mono already.", mention: ["user"], needs_reply: true }] }, { chat: "mcp" });
    expect(roomMessages(WS)[0]).toMatchObject({ text: "Which colour? I told @Monoliths already.", to: [ROOM_USER] });
  });

  it("sends nothing when one of them is wrong", async () => {
    await expect(ROOM_POST_TOOL.run({ messages: [{ text: "ok" }, { text: "hey", mention: ["nobody"] }] }, { chat: "mcp" })).rejects.toThrow(/no session "nobody"/);
    expect(roomMessages(WS)).toEqual([]);
  });

  it("doesn't drop what the user agreed", async () => {
    const rule = await say(ROOM_USER, "No commits", [], { agreement: true });
    expect(await ROOM_POST_TOOL.run({ messages: [], drop_agreements: [rule.id] }, { chat: "mcp" })).toContain("only they drop it");
    expect(roomMessages(WS)[0].agreement).toBe(true);
  });

  it("stops two sessions that don't settle it, and lets them ask the user", async () => {
    for (let i = 0; i < 3; i++) {
      await say("mcp", `no ${i}`, ["mono"]);
      await say("mono", `yes ${i}`, ["mcp"]);
    }
    expect(roomRefusal(roomMessages(WS), "mcp", ["mono"])).toContain('mention "user"');
    expect(roomRefusal(roomMessages(WS), "mcp", [ROOM_USER])).toBeNull();
    vi.advanceTimersByTime(1000);
    await say(ROOM_USER, "Go with yes", ["mcp", "mono"]);
    expect(roomRefusal(roomMessages(WS), "mcp", ["mono"])).toBeNull();
  });

  it("asks the user only when it asks something of a session that may do more", () => {
    setChatModeResolver((id) => (id === "mono" ? "skip" : "ask"));
    const call = (mention: string[], needs_reply: boolean) => checkPermission("RoomPost", { messages: [{ text: "x", mention, needs_reply }] }, "ask", []);
    expect(call(["mono"], true)).toBe("ask");
    expect(call(["mono"], false)).toBe("allow");
    expect(call(["menus"], true)).toBe("allow");
  });
});

describe("room_read", () => {
  it("finds by words or session, and what it shows doesn't arrive again", async () => {
    await say("mono", "Splitting App.tsx", []);
    await say("menus", "The menus are done", ["mcp"]);
    const out = await ROOM_READ_TOOL.run({ query: "app.tsx" }, { chat: "mcp" });
    expect(out).toContain("Splitting App.tsx");
    expect(out).not.toContain("The menus are done");
    expect(withRoomMail(base, "mcp", WS).take()).toHaveLength(1);
    expect(await ROOM_READ_TOOL.run({ session_id: "menus" }, { chat: "mono" })).toContain("The menus are done");
  });
});

describe("one file edited by two sessions", () => {
  it("is told to both once, the one that started first in front", async () => {
    const log = createFileActivityLog();
    log.editing("mono", "E:\\proj\\src\\App.tsx");
    log.editing("mcp", "E:/proj/src/App.tsx");
    const others = log.editors("mcp", "E:/proj/src/App.tsx");
    expect(others).toEqual(["mono"]);
    await tellSameFile(WS, "mcp", "E:/proj/src/App.tsx", others);
    await tellSameFile(WS, "mono", "E:\\proj\\src\\App.tsx", ["mcp"]);
    const [m, ...rest] = roomMessages(WS);
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ from: ROOM_APP, to: ["mono", "mcp"], needsReply: false });
    expect(m.text).toContain("`src/App.tsx`");
    log.end("mono");
    expect(log.editors("mcp", "E:/proj/src/App.tsx")).toEqual([]);
  });
});

it("shows a session as writing from when it reads a question until it writes", async () => {
  const q = await say("mono", "Anything left?", ["mcp"], { needsReply: true });
  const now = Date.now();
  expect(writingNow(roomMessages(WS), working, now)).toEqual([]);
  roomMailArrived(withRoomMail(base, "mcp", WS).take()[0]);
  expect(writingNow(roomMessages(WS), working, now)).toEqual(["mcp"]);
  vi.advanceTimersByTime(1000);
  await say("mcp", "No", [], { replyTo: q.id });
  expect(writingNow(roomMessages(WS), working, now)).toEqual([]);
});

it("is one room however the folder's path is written", () => {
  expect(roomKey("E:/Proj/")).toBe(roomKey("e:\\proj"));
  expect(roomKey("/home/A")).not.toBe(roomKey("/home/a"));
});

describe("what the live test showed", () => {
  it("gathers messages written one after the other before telling the turn", async () => {
    const inbox = withRoomMail(base, "mcp", WS);
    const arrived = vi.fn();
    inbox.onArrive(arrived);
    await say(ROOM_USER, "Which number?", ["mcp"], { needsReply: true });
    vi.advanceTimersByTime(GATHER_MS / 2);
    await say(ROOM_USER, "And which command?", ["mcp"], { needsReply: true });
    expect(arrived).not.toHaveBeenCalled();
    vi.advanceTimersByTime(GATHER_MS);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(inbox.take()).toHaveLength(1);
  });

  it("shows mails taken one after the other as one card", () => {
    const mail = (id: string) => ({ id, role: "user" as const, content: id, roomMail: [{ id, from: "mono", fromTitle: "Monoliths", text: id }] });
    const reply = { id: "r", role: "assistant" as const, content: "done" };
    const out = withMailTogether([mail("a"), mail("b"), reply, mail("c")]);
    expect(out.map((m) => m.roomMail?.map((i) => i.id))).toEqual([["a", "b"], undefined, ["c"]]);
    expect(out[0].content).toBe("a\n\nb");
  });

  it("starts the session that asked once it's answered, even if its turn ended", async () => {
    const q = await say("menus", "Which radius?", ["mcp"], { needsReply: true });
    await say("mcp", "8px", [], { replyTo: q.id });
    vi.advanceTimersByTime(WAKE_MS);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toBe("menus");
    expect(send.mock.calls[0][2]).toContain("8px");
  });

  it("tells two sessions with one title apart by the one picked", async () => {
    const twins = [{ id: "one", title: "Twin", working: true, modifiedAt: Date.now() }, { id: "two", title: "Twin", working: true, modifiedAt: Date.now() }];
    setSessionBridge({ members: () => twins, reach: () => "working" } as unknown as SessionBridge);
    expect((await postAsUser(WS, "@Twin hi", undefined, ["two"])).to).toEqual(["two"]);
  });

  it("doesn't notify the user of an answer as if it asked something", async () => {
    const q = await say(ROOM_USER, "Which number?", ["mcp"], { needsReply: true });
    await say("mcp", "Three", [], { replyTo: q.id });
    expect(notifyQuestion).not.toHaveBeenCalled();
  });
});
