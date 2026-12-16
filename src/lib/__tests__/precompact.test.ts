import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "@/lib/chatStore";

const agent = vi.hoisted(() => ({ calls: 0, result: { turns: 2, summary: "<summary>ahead</summary>" } as { turns: number; summary: string } | null }));
vi.mock("@/lib/agentLoader", () => ({
  loadAgent: async () => ({
    precompactChat: async () => {
      agent.calls++;
      return agent.result;
    },
  }),
}));

const { startPrecompaction, takePrecompaction } = await import("@/lib/precompact");

const chat = (over: Partial<Chat> = {}): Chat => ({
  id: "c1",
  title: "t",
  messages: [
    { id: "u1", role: "user", content: "uno", createdAt: 0 },
    { id: "a1", role: "assistant", content: "dos", createdAt: 0 },
  ],
  ...over,
});
const start = (c: Chat) =>
  startPrecompaction({ chat: c, modelId: "m", settings: {} as never, usedTokens: 150_000, workspace: null, planMode: false, confirmBeforeWrite: false, effort: "medium" });
const next = (c: Chat): Chat => ({ ...c, messages: [...c.messages, { id: "u2", role: "user", content: "tres", createdAt: 0 }] });

beforeEach(() => {
  agent.calls = 0;
  agent.result = { turns: 2, summary: "<summary>ahead</summary>" };
});

describe("summaries made ahead", () => {
  it("go to the chat's next turn once, on the same model", async () => {
    const c = chat();
    start(c);
    expect(await takePrecompaction(next(c), "m")).toEqual(agent.result);
    expect(takePrecompaction(next(c), "m")).toBeUndefined();
    start(c);
    expect(takePrecompaction(next(c), "other")).toBeUndefined();
  });

  it("are dropped when the chat changed under them", () => {
    const c = chat();
    start(c);
    expect(takePrecompaction({ ...next(c), compactedUpTo: 1, summary: "s" }, "m")).toBeUndefined();
    start(c);
    // A rewind or an edit replaced the reply they were made after.
    expect(takePrecompaction({ ...c, messages: [c.messages[0], { id: "a9", role: "assistant", content: "x", createdAt: 0 }] }, "m")).toBeUndefined();
  });

  it("aren't made twice for the chat as it is", () => {
    const c = chat();
    start(c);
    start(next(c));
    expect(agent.calls).toBeLessThanOrEqual(1);
  });
});
