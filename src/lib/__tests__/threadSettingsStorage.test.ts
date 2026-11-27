// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  return { metas: {} as Record<string, Record<string, unknown>>, writes: 0 };
});

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, a: { sessionId: string; json: string }) => {
    if (cmd === "nyxs_session_read" || cmd === "nyxs_session_read_meta") {
      const meta = fake.metas[a.sessionId];
      return { transcript: "", meta: meta ? JSON.stringify(meta) : "" };
    }
    if (cmd === "nyxs_list_sessions") {
      return Object.entries(fake.metas).map(([id, m]) => ({ id, meta: JSON.stringify(m), modifiedAt: 1, messageCount: 2 }));
    }
    if (cmd === "nyxs_session_write_meta") {
      fake.writes++;
      fake.metas[a.sessionId] = JSON.parse(a.json) as Record<string, unknown>;
      return null;
    }
    if (cmd === "nyxs_session_delete") {
      delete fake.metas[a.sessionId];
      return null;
    }
    return null;
  },
}));

import { deleteSession, listSessions, patchSessionMeta } from "@/lib/sessionStorage";
import type { ThreadSettings } from "@/lib/projects/types";

const WS = "C:/code/shop";
const settings: ThreadSettings = {
  mascot: { shape: "bean", colors: ["#32b763", "#baf3ca"], eyes: "big" },
  focus: "Tests",
  instructions: "Run vitest only for the files you touch.",
  allowedPaths: ["src/lib"],
  model: "claude-sonnet-5-5",
  effort: "low",
};

beforeEach(() => {
  fake.writes = 0;
  fake.metas = {
    "t-1": { title: "Fix checkout", createdAt: 1, model: "old-model", effort: "high", projectId: "p-1", projectRole: "thread", threadStatus: "review" },
  };
});

describe("a thread's settings on disk", () => {
  it("are saved with its title, model and effort, and listed back", async () => {
    await patchSessionMeta(WS, "t-1", { title: "Checkout tests", threadSettings: settings, model: "claude-sonnet-5-5", effort: "low" });
    expect(fake.metas["t-1"]).toMatchObject({ title: "Checkout tests", model: "claude-sonnet-5-5", effort: "low", threadStatus: "review", threadSettings: settings });
    const [row] = await listSessions(WS);
    expect(row.title).toBe("Checkout tests");
    expect(row.threadSettings).toEqual(settings);
  });

  it("can be cleared, and an unset effort goes back to the app's", async () => {
    await patchSessionMeta(WS, "t-1", { threadSettings: settings });
    await patchSessionMeta(WS, "t-1", { threadSettings: undefined, effort: undefined });
    expect(fake.metas["t-1"]).not.toHaveProperty("threadSettings");
    expect(fake.metas["t-1"]).not.toHaveProperty("effort");
    expect(fake.metas["t-1"].model).toBe("old-model");
    expect((await listSessions(WS))[0].threadSettings).toBeUndefined();
  });

  it("never bring back a session that isn't there or was deleted", async () => {
    await patchSessionMeta(WS, "missing", { threadSettings: settings });
    expect(fake.metas.missing).toBeUndefined();
    await deleteSession(WS, "t-1");
    const before = fake.writes;
    await patchSessionMeta(WS, "t-1", { threadSettings: settings });
    expect(fake.writes).toBe(before);
    expect(fake.metas["t-1"]).toBeUndefined();
  });
});
