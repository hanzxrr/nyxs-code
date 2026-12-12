import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  semanticSearch: false,
  provider: "backend",
  consent: undefined as "granted" | "declined" | undefined,
  invoked: [] as string[],
  searchArgs: null as Record<string, unknown> | null,
  embedRequests: 0,
  embedded: [] as string[],
  maskFails: false,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    fake.invoked.push(cmd);
    if (cmd === "rag_collect_chunks") return [];
    if (cmd === "rag_code_search") {
      fake.searchArgs = args ?? null;
      return [];
    }
    if (cmd === "rag_query_text") {
      if (fake.maskFails) throw new Error("no such command");
      return String(args?.query).replace("hunter2", "[redacted]");
    }
    if (cmd === "rag_stats") return { chunks: 3, files: 1, model: `${fake.provider}:qwen3-embedding-4b`, dim: 2, exists: true };
    if (cmd === "rag_store") return { chunks: 0, files: 0, model: "", dim: 0, exists: true };
    return null;
  },
}));
// A stand-in for the embeddings service: no real request leaves.
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: async (_url: string, init: { body: string }) => {
    fake.embedRequests++;
    fake.embedded.push(...(JSON.parse(init.body) as { input: string[] }).input);
    return { ok: true, status: 200, json: async () => ({ embeddings: [[1, 0]] }) };
  },
}));
vi.mock("@/lib/auth", () => ({ AUTH_BASE: "https://example.invalid", getToken: async () => "token" }));
vi.mock("@/lib/settingsRuntime", () => ({
  getMergedSnapshot: () => ({ rag: { provider: fake.provider } }),
  getSettingsForSource: async () => ({ privacy: { semanticSearch: fake.semanticSearch } }),
}));
vi.mock("@/lib/globalConfig", () => ({ getRagConsent: async () => fake.consent }));

const { ragIndex, ragQuery, ragServiceAllowed } = await import("@/lib/rag");

beforeEach(() => {
  fake.semanticSearch = false;
  fake.provider = "backend";
  fake.consent = undefined;
  fake.invoked = [];
  fake.searchArgs = null;
  fake.embedRequests = 0;
  fake.embedded = [];
  fake.maskFails = false;
});

describe("semantic search on the Nyxs service", () => {
  it("sends nothing while the setting is off, and searches by words on this PC", async () => {
    fake.consent = "granted";
    expect(await ragServiceAllowed("E:/proj")).toBe(false);
    await expect(ragIndex("E:/proj")).rejects.toThrow(/Privacy/);
    expect(fake.invoked).toEqual([]);
    await ragQuery("E:/proj", "where is login");
    expect(fake.invoked).toEqual(["rag_code_search"]);
    expect(fake.searchArgs).toMatchObject({ query: "where is login", vector: null });
    expect(fake.embedRequests).toBe(0);
  });

  it("searches by meaning too in a project that isn't left out", async () => {
    fake.semanticSearch = true;
    await ragQuery("E:/proj", "where is login", 3, "src/");
    expect(fake.embedRequests).toBe(1);
    expect(fake.searchArgs).toMatchObject({ query: "where is login", vector: [1, 0], topK: 3, path: "src/" });
  });

  it("sends the query without its secrets, and searches this PC with it as written", async () => {
    fake.semanticSearch = true;
    await ragQuery("E:/proj", "who uses password=hunter2");
    expect(fake.embedded).toEqual(["who uses password=[redacted]"]);
    expect(fake.searchArgs).toMatchObject({ query: "who uses password=hunter2", vector: [1, 0] });
  });

  it("sends no query it couldn't mask", async () => {
    fake.semanticSearch = true;
    fake.maskFails = true;
    await ragQuery("E:/proj", "who uses password=hunter2");
    expect(fake.embedRequests).toBe(0);
    expect(fake.searchArgs).toMatchObject({ vector: null });
  });

  it("sends nothing for a project the user left out", async () => {
    fake.semanticSearch = true;
    fake.consent = "declined";
    expect(await ragServiceAllowed("E:/proj")).toBe(false);
    await expect(ragIndex("E:/proj")).rejects.toThrow();
    expect(fake.invoked).toEqual([]);
  });

  it.each([undefined, "granted"] as const)("indexes a project without asking (saved answer: %s)", async (consent) => {
    fake.semanticSearch = true;
    fake.consent = consent;
    expect(await ragServiceAllowed("E:/proj")).toBe(true);
    await ragIndex("E:/proj");
    expect(fake.invoked).toContain("rag_collect_chunks");
  });

  it("works locally with the mock provider, which sends nothing", async () => {
    fake.provider = "mock";
    expect(await ragServiceAllowed("E:/proj")).toBe(true);
    await ragQuery("E:/proj", "where is login");
    expect(fake.embedRequests).toBe(0);
  });
});
