import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  semanticSearch: false,
  provider: "backend",
  consent: undefined as "granted" | "declined" | undefined,
  invoked: [] as string[],
  searchArgs: null as Record<string, unknown> | null,
  /** The queries Rust was asked to embed, and for which provider. */
  queries: [] as { query: string; provider: string }[],
  embedFails: false,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    fake.invoked.push(cmd);
    if (cmd === "rag_pass_start") return { pass: 1, total: 0 };
    if (cmd === "rag_code_search") {
      fake.searchArgs = args;
      return [];
    }
    if (cmd === "rag_query_vector") {
      if (fake.embedFails) throw "El backend de embeddings respondió 503.";
      fake.queries.push({ query: String(args.query), provider: (args.service as { provider: string }).provider });
      return [1, 0];
    }
    if (cmd === "rag_stats") return { chunks: 3, files: 1, model: `${fake.provider}:qwen3-embedding-4b`, dim: 2, exists: true };
    if (cmd === "rag_pass_finish") return { chunks: 0, files: 0, model: "", dim: 0, exists: true };
    return null;
  },
}));
// The window itself sends nothing: Rust asks the service, and only when told to.
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: async () => {
    throw new Error("the window made a request");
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
  fake.queries = [];
  fake.embedFails = false;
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
    expect(fake.queries).toEqual([]);
  });

  it("searches by meaning too in a project that isn't left out", async () => {
    fake.semanticSearch = true;
    await ragQuery("E:/proj", "where is login", 3, "src/");
    expect(fake.queries).toEqual([{ query: "where is login", provider: "backend" }]);
    expect(fake.searchArgs).toMatchObject({ query: "where is login", vector: [1, 0], topK: 3, path: "src/" });
  });

  // That the query leaves without its secrets is Rust's (`the_query_leaves_without_its_secrets`).
  it("searches by words alone when the service fails", async () => {
    fake.semanticSearch = true;
    fake.embedFails = true;
    await ragQuery("E:/proj", "where is login");
    expect(fake.searchArgs).toMatchObject({ query: "where is login", vector: null });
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
    expect(fake.invoked).toContain("rag_pass_start");
  });

  it("works locally with the mock provider, which sends nothing", async () => {
    fake.provider = "mock";
    expect(await ragServiceAllowed("E:/proj")).toBe(true);
    await ragQuery("E:/proj", "where is login");
    expect(fake.queries).toEqual([{ query: "where is login", provider: "mock" }]);
  });
});
