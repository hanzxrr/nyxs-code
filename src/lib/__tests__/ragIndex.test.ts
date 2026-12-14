import { beforeEach, describe, expect, it, vi } from "vitest";

interface Call {
  cmd: string;
  args: Record<string, unknown>;
}

const fake = vi.hoisted(() => ({
  provider: "backend",
  calls: [] as Call[],
  /** How many new texts the pass has (src-tauri/src/rag.rs finds them and keeps them). */
  total: 0,
  /** The batch (1-based) that fails, if any. */
  failOn: 0,
  /** One for each time the session is asked for its token; the last one repeats. */
  tokens: [] as (string | null)[],
  requests: 0,
}));

const BATCH = 64;

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    fake.calls.push({ cmd, args });
    if (cmd === "rag_pass_start") return { pass: 7, total: fake.total };
    if (cmd === "rag_pass_embed") {
      const batch = fake.calls.filter((c) => c.cmd === cmd).length;
      if (batch === fake.failOn) throw "El backend de embeddings respondió 503.";
      return Math.min(batch * BATCH, fake.total);
    }
    if (cmd === "rag_pass_finish") return { chunks: 3, files: 1, model: "m", dim: 2, exists: true };
    return null;
  },
}));

// The window itself asks the service for nothing: Rust does.
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: async () => {
    fake.requests++;
    throw new Error("the window made a request");
  },
}));
vi.mock("@/lib/auth", () => ({
  AUTH_BASE: "https://example.invalid",
  getToken: async () => (fake.tokens.length > 1 ? fake.tokens.shift() : fake.tokens[0]),
}));
vi.mock("@/lib/settingsRuntime", () => ({
  getMergedSnapshot: () => ({ rag: { provider: fake.provider, embeddingModel: "embed-1", maxFileSize: 1000 } }),
  // Semantic search on, and this project allowed (see ragConsent.test.ts for when it isn't).
  getSettingsForSource: async () => ({ privacy: { semanticSearch: true } }),
}));
vi.mock("@/lib/globalConfig", () => ({ getRagConsent: async () => "granted" }));

const { ragIndex } = await import("@/lib/rag");

const steps = () => fake.calls.map((c) => c.cmd);
const services = () => fake.calls.filter((c) => c.cmd === "rag_pass_embed").map((c) => c.args.service);

beforeEach(() => {
  Object.assign(fake, { provider: "backend", calls: [], total: 0, failOn: 0, tokens: ["token"], requests: 0 });
});

describe("indexing the project", () => {
  it("asks for batch after batch until every text is embedded, and then for the last save", async () => {
    fake.total = 130;
    const progress: string[] = [];
    const stats = await ragIndex("E:/proj", (p) => progress.push(`${p.phase} ${p.embedded}/${p.total}`));
    expect(fake.calls[0]).toEqual({
      cmd: "rag_pass_start",
      args: { workspace: "E:/proj", maxFileBytes: 1000, model: "backend:embed-1" },
    });
    expect(steps().slice(1)).toEqual(["rag_pass_embed", "rag_pass_embed", "rag_pass_embed", "rag_pass_finish"]);
    expect(fake.calls.slice(1).every((c) => c.args.workspace === "E:/proj" && c.args.pass === 7)).toBe(true);
    expect(progress).toEqual([
      "collecting 0/0",
      "embedding 64/130",
      "embedding 128/130",
      "embedding 130/130",
      "storing 130/130",
      "done 130/130",
    ]);
    expect(stats).toMatchObject({ chunks: 3 });
    expect(fake.requests).toBe(0);
  });

  it("says where the service is and who asks, with the session's token of each moment", async () => {
    fake.total = 100;
    fake.tokens = ["first", "renewed"];
    await ragIndex("E:/proj");
    const backend = { provider: "backend", url: "https://example.invalid/api/embeddings", model: "embed-1" };
    expect(services()).toEqual([
      { ...backend, token: "first" },
      { ...backend, token: "renewed" },
    ]);
  });

  it("stops at a batch that fails, without a last save", async () => {
    fake.total = 600;
    fake.failOn = 2;
    await expect(ragIndex("E:/proj")).rejects.toMatch(/503/);
    expect(steps()).toEqual(["rag_pass_start", "rag_pass_embed", "rag_pass_embed"]);
  });

  it("stops once the user signs out", async () => {
    fake.total = 600;
    fake.tokens = ["token", null];
    await expect(ragIndex("E:/proj")).rejects.toThrow("No hay sesión iniciada");
    expect(steps()).toEqual(["rag_pass_start", "rag_pass_embed"]);
  });

  it("still updates the index when nothing is new, for files moved or deleted, also signed out", async () => {
    fake.tokens = [null];
    await ragIndex("E:/proj");
    expect(steps()).toEqual(["rag_pass_start", "rag_pass_finish"]);
  });

  it("the mock provider needs no session and gets no address to send to", async () => {
    fake.provider = "mock";
    fake.tokens = [null];
    fake.total = 1;
    await ragIndex("E:/proj");
    expect(fake.calls[0].args.model).toBe("mock:embed-1");
    expect(services()).toEqual([{ provider: "mock" }]);
  });
});
