import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryHit, RagHit } from "@/lib/rag";

const fake = vi.hoisted(() => ({
  hits: [] as RagHit[],
  history: [] as HistoryHit[],
  queries: [] as unknown[][],
  workspaces: { "chat-a": "E:/proj" } as Record<string, string>,
  open: null as string | null,
  deny: [] as string[],
}));

vi.mock("@/lib/rag", () => ({
  HISTORY_KINDS: ["session", "summary", "message", "memory", "commit"],
  ragQuery: async (...args: unknown[]) => {
    fake.queries.push(args);
    return fake.hits;
  },
  ragHistoryQuery: async (...args: unknown[]) => {
    fake.queries.push(["history", ...args]);
    return fake.history;
  },
}));
vi.mock("@/lib/sessionBridge", () => ({ sessionBridge: () => ({ workspaceOf: (id: string) => fake.workspaces[id] ?? null }) }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => fake.open }));
vi.mock("@/lib/settingsRuntime", () => ({
  getMergedSnapshot: () => ({}),
  settingsSnapshotFor: () => ({ merged: { permissions: { deny: fake.deny } } }),
}));

const { handleCodeSearchMcp } = await import("@/lib/codeSearchMcp");
const { checkPermission } = await import("@/lib/permissions");
const { describeToolCall } = await import("@/lib/toolDetail");

type Json = Record<string, unknown>;

const hit = (path: string, via: RagHit["via"] = "both"): RagHit => ({ path, startLine: 1, endLine: 3, score: 1, via, snippet: `code of ${path}` });

async function call(args: Json, chat?: string, name = "search_code"): Promise<{ text: string; isError?: boolean }> {
  const res = await handleCodeSearchMcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, chat);
  const result = res.result as { content: { text: string }[]; isError?: boolean };
  return { text: result.content[0].text, isError: result.isError };
}

beforeEach(() => {
  fake.hits = [];
  fake.history = [];
  fake.queries = [];
  fake.open = null;
  fake.deny = [];
});

describe("the code search MCP server", () => {
  it("offers the code and the history searches, read-only and seen without searching for them", async () => {
    const res = await handleCodeSearchMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (res.result as { tools: Json[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(["search_code", "search_history"]);
    for (const tool of tools) {
      expect(tool).toMatchObject({ annotations: { readOnlyHint: true }, _meta: { "anthropic/alwaysLoad": true } });
      expect((tool.inputSchema as Json).required).toEqual(["query"]);
    }
  });

  it("searches the history and says what each match is, when and from which session", async () => {
    fake.history = [
      { kind: "summary", title: "Effort per session", at: new Date(2026, 11, 4, 12).getTime(), session: "calm-river", snippet: "…the effort moved to each chat…", score: 1 },
      { kind: "commit", title: "Break the import cycle", at: new Date(2026, 11, 5, 12).getTime(), session: "6baa7fdd56", snippet: "It froze the app", score: 0.5 },
      { kind: "memory", title: "[feedback] Answer in Spanish", at: 0, session: "", snippet: "Spanish only", score: 0.4 },
    ];
    const out = await call({ query: "effort", kind: "summary", limit: 2 }, "chat-a", "search_history");
    expect(fake.queries).toEqual([["history", "E:/proj", "effort", 2, "summary"]]);
    expect(out.text).toContain('## 1. summary · 2026-12-04 · session "Effort per session" (calm-river)\n…the effort moved to each chat…');
    expect(out.text).toContain("## 2. commit 6baa7fdd56 · 2026-12-05 · Break the import cycle");
    expect(out.text).toContain("## 3. memory · undated · [feedback] Answer in Spanish");
    const wrong = await call({ query: "x", kind: "decision" }, "chat-a", "search_history");
    expect(wrong.text).toMatch(/Unknown kind "decision"/);
  });

  it("searches the asking chat's folder and returns each passage with how it was found", async () => {
    fake.hits = [hit("src/a.ts"), hit("src/b.ts", "keywords")];
    const out = await call({ query: "normalizeProject", limit: 3, path: "src" }, "chat-a");
    expect(fake.queries).toEqual([["E:/proj", "normalizeProject", 3, "src"]]);
    expect(out.isError).toBeUndefined();
    expect(out.text).toContain("## 1. src/a.ts:1-3  (name + meaning)\ncode of src/a.ts");
    expect(out.text).toContain("## 2. src/b.ts:1-3  (name)");
  });

  it("leaves out files a deny rule keeps the agent from reading", async () => {
    fake.deny = ["Read(secrets/**)"];
    fake.hits = [hit("secrets/keys.ts"), hit("src/a.ts")];
    const out = await call({ query: "key" }, "chat-a");
    expect(out.text).not.toContain("secrets/keys.ts");
    expect(out.text).toContain("src/a.ts");
  });

  it("falls back to the folder open in the app, and says so when there is none", async () => {
    expect(await call({ query: "x" }, "unknown-chat")).toMatchObject({ isError: true });
    fake.open = "E:/open";
    await call({ query: "x" });
    expect(fake.queries[0][0]).toBe("E:/open");
  });

  it("never asks the user, and reads in the chat like the built-in search", () => {
    for (const mode of ["ask", "plan", "acceptEdits"] as const) {
      for (const tool of ["mcp__nyxs-search__search_code", "mcp__nyxs-search__search_history", "search_history"]) {
        expect(checkPermission(tool, { query: "x" }, mode, [])).toBe("allow");
      }
    }
    expect(describeToolCall("mcp__nyxs-search__search_code", { query: "where is login" })).toEqual({ name: "retrieve_context", detail: "where is login" });
    expect(describeToolCall("mcp__nyxs-search__search_history", { query: "last fix" })).toEqual({ name: "search_history", detail: "last fix" });
  });
});
