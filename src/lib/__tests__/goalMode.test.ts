import { describe, expect, it, vi } from "vitest";
import type { Dispatch, SetStateAction } from "react";
import type { Chat } from "@/lib/chatStore";
import type { AssistantTurn } from "@/lib/assistantTurn";

vi.mock("@/lib/models", () => ({
  getModel: (id: string) => (id === "m" ? { id: "m", provider: "deepseek" } : id === "cli" ? { id: "cli", provider: "codex" } : undefined),
  PROVIDERS: {},
}));
const asked = vi.hoisted(() => [] as { modelId: string; prompt: string; effort?: string }[]);
vi.mock("@/lib/ai", () => ({
  askModelOnce: async (modelId: string, _s: unknown, prompt: string, opts?: { effort?: string }) => {
    asked.push({ modelId, prompt, effort: opts?.effort });
    return '{"met": false, "reason": "2 tests fail"}';
  },
}));
vi.mock("@/lib/settings", () => ({ hasKey: () => true }));

const { goalTurnEnded, judgeGoal, setPendingGoal, takePendingGoal } = await import("@/lib/goalMode");
const { MAX_GOAL_TURNS, newGoal, goalKickoff } = await import("@/lib/goal");
type BackgroundJob = import("@/lib/goal").BackgroundJob;

function setup(chat: Partial<Chat>, verdict: { met: boolean; impossible?: boolean; reason: string } | null, opts: { queued?: boolean } = {}) {
  let chats: Chat[] = [{ id: "c", title: "t", messages: [], model: "m", workspace: "D:/p", ...chat }];
  const setChats: Dispatch<SetStateAction<Chat[]>> = (next) => {
    chats = typeof next === "function" ? next(chats) : next;
  };
  const turns: AssistantTurn[] = [];
  const env = {
    settings: {} as never,
    effectiveModel: "m",
    workspace: "D:/p",
    liveChat: (id: string) => chats.find((c) => c.id === id),
    setChats,
    turnRunning: () => false,
    queued: () => opts.queued ?? false,
    buildChatHistory: async () => ({ history: [], compaction: { upTo: 0, hadSummary: false } }),
    streamTurn: async (t: AssistantTurn) => {
      turns.push(t);
    },
    judge: vi.fn(async () => verdict),
    notifyDone: vi.fn(),
    repromptMs: 1000,
  };
  return { env, turns, chat: () => chats[0] };
}

describe("the goal loop", () => {
  it("gives the agent another turn while the goal isn't met, with a notice saying why", async () => {
    const { env, turns, chat } = setup({ goal: newGoal("payment tests pass") }, { met: false, reason: "2 refund tests fail" });
    await goalTurnEnded("c", "done", env);
    expect(chat().goal).toMatchObject({ status: "active", turns: 1, lastReason: "2 refund tests fail" });
    const notice = chat().messages.at(-1)!;
    expect(notice.notice).toMatchObject({ kind: "goal", goal: { state: "notMet", turns: 1, reason: "2 refund tests fail" } });
    expect(turns).toHaveLength(1);
    expect(turns[0].history.at(-1)?.content).toContain("2 refund tests fail");
    expect(turns[0].snapshotId).toBe(notice.id);
  });

  it("stops and says so once the goal is met", async () => {
    const { env, turns, chat } = setup({ goal: { ...newGoal("build passes"), turns: 3 } }, { met: true, reason: "the build succeeded" });
    await goalTurnEnded("c", "done", env);
    expect(chat().goal).toMatchObject({ status: "met", turns: 4 });
    expect(chat().messages.at(-1)).toMatchObject({ content: "", notice: { kind: "goal", goal: { state: "met", turns: 4 } } });
    expect(turns).toHaveLength(0);
  });

  it("waits for background work with one notice instead of pushing the agent on", async () => {
    const { env, turns, chat } = setup({ goal: newGoal("every feature audited") }, { met: false, reason: "the audit is still running" });
    let jobs: BackgroundJob[] = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, kind: "agent" as const, label: `Audit part ${i}` }));
    const waiting = { ...env, backgroundJobs: () => jobs };
    await goalTurnEnded("c", "done", waiting);
    await goalTurnEnded("c", "done", waiting);
    expect(env.judge).not.toHaveBeenCalled();
    expect(turns).toHaveLength(0);
    expect(chat().goal).toMatchObject({ status: "active", turns: 0, waiting: { agents: 5, shells: 0 } });
    // One notice for the whole wait, not one per turn.
    expect(chat().messages.map((m) => m.notice?.goal?.state)).toEqual(["waiting"]);

    // The turn the last one wakes the chat with is checked as usual.
    jobs = [];
    await goalTurnEnded("c", "done", waiting);
    expect(env.judge).toHaveBeenCalledOnce();
    expect(chat().goal?.waiting).toBeUndefined();
    expect(turns).toHaveLength(1);
  });

  it("checks in with the agent when the wait grows long, then lets the session wait for the user", async () => {
    vi.useFakeTimers();
    try {
      const { env, turns, chat } = setup({ goal: newGoal("site deployed") }, { met: false, reason: "r" });
      const jobs: BackgroundJob[] = [{ id: "b1", kind: "shell", label: "npm run dev" }];
      const waiting = { ...env, backgroundJobs: () => jobs, checkinMs: 1000 };
      await goalTurnEnded("c", "done", waiting);
      expect(turns).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(turns).toHaveLength(1);
      expect(turns[0].history.at(-1)?.content).toContain("b1 · command · npm run dev");
      expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "checkin", shells: 1, last: false });
      expect(chat().goal).toMatchObject({ checkins: 1, idleCheckins: 1 });

      // Each check-in waits twice as long as the last; the third is the last one.
      await goalTurnEnded("c", "done", waiting);
      await vi.advanceTimersByTimeAsync(1999);
      expect(turns).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(turns).toHaveLength(2);
      await goalTurnEnded("c", "done", waiting);
      await vi.advanceTimersByTimeAsync(4000);
      expect(turns).toHaveLength(3);
      expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "checkin", last: true });
      expect(turns[2].history.at(-1)?.content).toContain("won't wake this session");
      await goalTurnEnded("c", "done", waiting);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(turns).toHaveLength(3);
      expect(env.judge).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the agent to go on when the work it waited for is gone without waking the chat", async () => {
    vi.useFakeTimers();
    try {
      const { env, turns, chat } = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
      let jobs: BackgroundJob[] = [{ id: "a1", kind: "agent", label: "Audit" }];
      const waiting = { ...env, backgroundJobs: () => jobs, checkinMs: 1000 };
      await goalTurnEnded("c", "done", waiting);
      jobs = [];
      await vi.advanceTimersByTimeAsync(1000);
      expect(turns).toHaveLength(1);
      expect(turns[0].history.at(-1)?.content).toContain("no longer running");
      expect(chat().messages.at(-1)?.notice?.goal?.state).toBe("resumed");
      expect(chat().goal?.waiting).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends the goal when the check finds it can't be met", async () => {
    const { env, turns, chat } = setup({ goal: newGoal("use the v3 API") }, { met: false, impossible: true, reason: "the v3 API doesn't exist" });
    await goalTurnEnded("c", "done", env);
    expect(chat().goal).toMatchObject({ status: "failed", turns: 1, lastReason: "the v3 API doesn't exist" });
    expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "failed", reason: "the v3 API doesn't exist" });
    expect(turns).toHaveLength(0);
    // A failed goal isn't checked again.
    await goalTurnEnded("c", "done", env);
    expect(env.judge).toHaveBeenCalledOnce();
  });

  it("gives each notice the goal's time and tokens so far", async () => {
    const { env, chat } = setup({ goal: newGoal("x", Date.now() - 4 * 60_000, 1000), usageTotals: { input: 0, output: 86_000, cacheRead: 0, cacheWrite: 0 } }, { met: false, reason: "r" });
    await goalTurnEnded("c", "done", env);
    const notice = chat().messages.at(-1)?.notice?.goal;
    expect(notice?.tokens).toBe(85_000);
    expect(notice?.durationMs).toBeGreaterThanOrEqual(4 * 60_000);
  });

  it("pauses on a stop or an error without checking", async () => {
    const { env, chat } = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
    await goalTurnEnded("c", "stopped", env);
    expect(chat().goal).toMatchObject({ status: "paused", pausedBy: "user", turns: 0 });
    expect(env.judge).not.toHaveBeenCalled();
    // An error says so in the chat; the user's own stop doesn't need to.
    expect(chat().messages).toHaveLength(0);
    const failed = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
    await goalTurnEnded("c", "error", failed.env);
    expect(failed.chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "paused", pausedBy: "error" });
  });

  it("picks a paused goal up again after the user's next turn", async () => {
    const { env, turns, chat } = setup({ goal: { ...newGoal("x"), status: "paused", pausedBy: "user", turns: 2 } }, { met: false, reason: "r" });
    await goalTurnEnded("c", "done", env);
    expect(chat().goal).toMatchObject({ status: "active", turns: 3 });
    expect(turns).toHaveLength(1);
  });

  it("stops at the turn limit and waits for the user", async () => {
    const { env, turns, chat } = setup({ goal: { ...newGoal("x"), turns: MAX_GOAL_TURNS - 1 } }, { met: false, reason: "still failing" });
    await goalTurnEnded("c", "done", env);
    expect(chat().goal).toMatchObject({ status: "paused", pausedBy: "limit", turns: MAX_GOAL_TURNS });
    expect(chat().messages.at(-1)?.notice?.goal?.state).toBe("limit");
    expect(turns).toHaveLength(0);
  });

  it("lets a queued message go first", async () => {
    const queued = setup({ goal: newGoal("x") }, { met: false, reason: "r" }, { queued: true });
    await goalTurnEnded("c", "done", queued.env);
    expect(queued.turns).toHaveLength(0);
    expect(queued.chat().goal?.turns).toBe(1);
  });

  it("sends the agent on when the check can't run, a few times, then pauses", async () => {
    vi.useFakeTimers();
    try {
      const { env, turns, chat } = setup({ goal: newGoal("x") }, null);
      for (let i = 1; i <= 3; i++) {
        await goalTurnEnded("c", "done", env);
        expect(chat().goal).toMatchObject({ status: "active", interruptions: i });
        await vi.advanceTimersByTimeAsync(1000 * 2 ** (i - 1));
        expect(turns).toHaveLength(i);
        expect(turns[i - 1].history.at(-1)?.content).toContain("the goal check could not complete");
        expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "retry", cause: "" });
      }
      await goalTurnEnded("c", "done", env);
      expect(chat().goal).toMatchObject({ status: "paused", pausedBy: "unchecked" });
      expect(env.notifyDone).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the agent on after a turn that failed on the way, and pauses on the usage limit", async () => {
    vi.useFakeTimers();
    try {
      const { env, turns, chat } = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
      await goalTurnEnded("c", "error", env, { message: "⚠️ Error: Claude Code terminó sin respuesta (código 1)", usageLimit: false });
      expect(turns).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(turns).toHaveLength(1);
      expect(turns[0].history.at(-1)?.content).toContain("ended before the goal could be checked: Claude Code terminó sin respuesta (código 1)");
      expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "retry", cause: "Claude Code terminó sin respuesta (código 1)" });
      // A good check starts the count over.
      await goalTurnEnded("c", "done", env);
      expect(chat().goal?.interruptions).toBeUndefined();

      await goalTurnEnded("c", "error", env, { message: "You've hit your usage limit", usageLimit: true });
      expect(chat().goal).toMatchObject({ status: "paused", pausedBy: "usage" });
      expect(chat().messages.at(-1)?.notice?.goal).toMatchObject({ state: "paused", pausedBy: "usage" });

      // A failure a new turn can't get past (a sign-in) pauses it.
      const auth = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
      await goalTurnEnded("c", "error", auth.env, { message: "Claude Code no tiene una sesión iniciada", usageLimit: false });
      expect(auth.chat().goal).toMatchObject({ status: "paused", pausedBy: "error" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the user once, when the goal's work is done, not after every turn on the way", async () => {
    const going = setup({ goal: newGoal("x") }, { met: false, reason: "r" });
    await goalTurnEnded("c", "done", going.env);
    expect(going.env.notifyDone).not.toHaveBeenCalled();
    const met = setup({ goal: newGoal("x") }, { met: true, reason: "done" });
    await goalTurnEnded("c", "done", met.env);
    expect(met.env.notifyDone).toHaveBeenCalledWith("c");
  });

  it("asks the chat's own model at low effort, an agent CLI's too", async () => {
    const verdict = await judgeGoal("tests pass", [{ id: "1", role: "user", content: "/goal tests pass", createdAt: 0 }], "cli", {} as never);
    expect(verdict).toEqual({ met: false, reason: "2 tests fail" });
    expect(asked.at(-1)?.modelId).toBe("cli");
    expect(asked.at(-1)?.effort).toBe("low");
    expect(asked.at(-1)?.prompt).toContain("<goal>tests pass</goal>");
  });

  it("hands a new session started by /goal its goal", () => {
    const message = setPendingGoal("ship it");
    expect(message).toBe(goalKickoff("ship it"));
    expect(takePendingGoal("something else")).toBeUndefined();
    setPendingGoal("ship it");
    expect(takePendingGoal(message)).toMatchObject({ text: "ship it", status: "active", turns: 0 });
    expect(takePendingGoal(message)).toBeUndefined();
  });
});
