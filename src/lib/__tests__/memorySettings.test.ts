import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ memory: {} as { searchChats?: boolean; offerToSave?: boolean } }));
vi.mock("@/lib/settingsRuntime", async (orig) => ({
  ...(await orig<typeof import("@/lib/settingsRuntime")>()),
  getMergedSnapshot: () => ({ memory: fake.memory }),
  settingsSnapshotFor: () => ({ merged: { memory: fake.memory }, perSource: {}, projectTrusted: true }),
}));
vi.mock("@/lib/workspace", async (orig) => ({ ...(await orig<typeof import("@/lib/workspace")>()), loadWorkspace: () => "E:/proj" }));

const { handleCodeSearchMcp } = await import("@/lib/codeSearchMcp");
const { buildSystemPromptBlocks, clearSystemPromptCache } = await import("@/lib/systemPrompt");

const listed = async () => {
  const res = (await handleCodeSearchMcp({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: { tools: { name: string }[] } };
  return res.result.tools.map((t) => t.name);
};

beforeEach(() => {
  fake.memory = {};
  clearSystemPromptCache();
});

describe("Settings › Your Nyxs › Memory", () => {
  it("offers the earlier sessions' search until it is turned off", async () => {
    expect(await listed()).toContain("search_history");
    fake.memory = { searchChats: false };
    expect(await listed()).not.toContain("search_history");
    const res = (await handleCodeSearchMcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_history", arguments: { query: "x" } } })) as { result: { isError?: boolean } };
    expect(res.result.isError).toBe(true);
  });

  it("lets the agent offer to save memories until that is turned off", () => {
    expect(buildSystemPromptBlocks({ workspace: "E:/proj" }).join("\n")).toContain("briefly OFFER to save it");
    fake.memory = { offerToSave: false };
    clearSystemPromptCache();
    const prompt = buildSystemPromptBlocks({ workspace: "E:/proj" }).join("\n");
    expect(prompt).not.toContain("briefly OFFER to save it");
    expect(prompt).toContain("Only save when the user asks you to.");
  });
});
