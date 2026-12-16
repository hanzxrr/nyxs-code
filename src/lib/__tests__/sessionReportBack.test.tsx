// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/chatStore";
import type { AssistantTurn } from "@/lib/assistantTurn";
import type { SessionSummary } from "@/lib/sessionStorage";

// A coordinator asked another session with send_to_session for a report; the reply went to the room
// as news and waited until the user wrote again. Now the reply of the turn that takes the message
// comes back to the sender by itself, as a created session's first reply does.

vi.mock("@/lib/sessionStorage", async (original) => ({ ...(await original<typeof import("@/lib/sessionStorage")>()), saveSession: vi.fn(async () => undefined) }));
vi.mock("@/lib/models", async (original) => ({
  ...(await original<typeof import("@/lib/models")>()),
  getModel: (id: string) => ({ id, apiModel: id, name: id, provider: "anthropic" }),
}));
vi.mock("@/lib/settings", async (original) => ({ ...(await original<typeof import("@/lib/settings")>()), hasKey: () => true }));
vi.mock("@/lib/sessionModels", async (original) => ({ ...(await original<typeof import("@/lib/sessionModels")>()), drivableModels: () => [{ id: "m" }] }));
vi.mock("@/lib/projects/cloudRoute", () => ({ routeToCloud: async () => false }));

import { noteTurnEnded } from "@/lib/sessionBridge";
import { sessionToolFor } from "@/lib/sessionTools";
import { useSessionBridge } from "@/lib/useSessionBridge";

const WS = "E:\\proj";
const send = sessionToolFor("SendToSession")!;
let liveChats: { current: Chat[] };
let turns: string[];

const chat = (id: string): Chat => ({ id, title: `Title ${id}`, messages: [], workspace: WS, model: "m" });
const messagesOf = (id: string) => liveChats.current.find((c) => c.id === id)?.messages ?? [];

function mount() {
  liveChats = { current: [chat("coord"), chat("worker")] };
  turns = [];
  const streamAssistantTurn = vi.fn(async (turn: AssistantTurn) => {
    turns.push(turn.chatId);
    const reply = { id: crypto.randomUUID(), role: "assistant" as const, content: `Done in ${turn.chatId}: hash abc123, 40 ms`, createdAt: Date.now() };
    liveChats.current = liveChats.current.map((c) => (c.id === turn.chatId ? { ...c, messages: [...c.messages, reply] } : c));
  });
  const deps = {
    streamAssistantTurn,
    chats: liveChats.current,
    sessions: liveChats.current.map((c) => ({ id: c.id, title: c.title, workspace: WS, modifiedAt: 1 }) as SessionSummary),
    setChats: vi.fn(),
    refreshSessions: vi.fn(),
    buildChatHistory: vi.fn(async () => ({ history: [], compaction: undefined })),
    liveChatsRef: liveChats,
    hydratedRef: { current: new Set(["coord", "worker"]) },
    abortControllers: { current: new Map() },
    turnsDone: { current: new Map() },
    workspace: WS,
    settings: {},
    effectiveModel: "m",
    effort: () => "medium",
  };
  renderHook(() => useSessionBridge(deps as unknown as Parameters<typeof useSessionBridge>[0]));
}

/** Lets the bridge's queued turns run to their end. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  noteTurnEnded("coord", "done");
  mount();
});
afterEach(cleanup);

describe("send_to_session's report_back", () => {
  it("hands the reply of the turn that took the message back to the sender, and starts its turn", async () => {
    const out = await send.run({ session_id: "worker", message: "Mide el arranque y repórtame el hash y lo medido." }, { chat: "coord" });
    expect(out).toContain("Its reply will arrive here as a message");
    await settle();
    expect(turns).toEqual(["worker", "coord"]);
    const asked = messagesOf("worker")[0];
    expect(asked.content).toContain("Your final reply in this turn goes back to it by itself");
    const report = messagesOf("coord")[0];
    expect(report.content).toContain('Reply from the session "Title worker" (worker), to the message you sent it:');
    expect(report.content).toContain("> Done in worker: hash abc123, 40 ms");
    expect(report.fromSession).toMatchObject({ id: "worker", reply: true });
  });

  it("sends nothing back with report_back: false", async () => {
    const out = await send.run({ session_id: "worker", message: "Para cuando puedas: ya está en main.", report_back: false }, { chat: "coord" });
    expect(out).toContain("Read the session later");
    await settle();
    expect(turns).toEqual(["worker"]);
    expect(messagesOf("coord")).toEqual([]);
    expect(messagesOf("worker")[0].content).not.toContain("goes back to it");
  });

  it("doesn't wake a sender whose turn the user stopped: the reply waits in its conversation", async () => {
    noteTurnEnded("coord", "stopped");
    await send.run({ session_id: "worker", message: "Repórtame el hash y lo medido." }, { chat: "coord" });
    await settle();
    expect(turns).toEqual(["worker"]);
    expect(messagesOf("coord")).toHaveLength(1);
    expect(messagesOf("coord")[0].content).toContain("hash abc123");
  });
});
