import { describe, expect, it, vi } from "vitest";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import type { ModelInfo } from "@/lib/models";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

const { buildSystemPromptCacheBlocks } = await import("@/lib/systemPrompt");
const { buildSubagentSystemPrompt } = await import("@/lib/subagentPrompts");
const { modelIdentitySection, promptModelOf } = await import("@/lib/prompts/modelIdentity");
const { createSubagentRunner } = await import("@/lib/turnSubagents");
const { newToolSession } = await import("@/lib/fileStateCache");

const qwen: ModelInfo = { id: "openrouter:qwen3.8-flash-next", apiModel: "qwen3.8-flash-next", name: "Qwen3.8 Flash Next", description: "", provider: "openrouter" };
const sonnet: ModelInfo = { id: "anthropic:claude-sonnet-4-5", apiModel: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", description: "", provider: "anthropic" };

describe("promptModelOf", () => {
  it("names the model, its API id and the provider that serves it", () => {
    expect(promptModelOf(qwen)).toEqual({ name: "Qwen3.8 Flash Next", id: "qwen3.8-flash-next", provider: "OpenRouter" });
  });

  it("falls back to the id without a name and describes a custom endpoint", () => {
    const m = promptModelOf({ ...qwen, name: " ", provider: "custom" });
    expect(m.name).toBe("qwen3.8-flash-next");
    expect(m.provider).toBe("a custom OpenAI-compatible endpoint");
    expect(modelIdentitySection(m)).toContain("the model `qwen3.8-flash-next`, served");
  });
});

describe("the model block of the main prompt", () => {
  const base = { workspace: "/ws", date: "2026-11-29" };

  it("tells the agent the session's model, in a stable block before the date", () => {
    const { blocks, cacheIndex, reminders } = buildSystemPromptCacheBlocks({ ...base, model: promptModelOf(qwen) });
    const block = blocks.find((b) => b.startsWith("# Your model"));
    expect(block).toContain("Qwen3.8 Flash Next (`qwen3.8-flash-next`), served through OpenRouter");
    expect(block).toContain("Never claim to be a different model");
    expect(blocks.indexOf(block!)).toBe(cacheIndex - 1);
    expect(blocks[cacheIndex]).toBe("Today's date is 2026-11-29.");
    expect(reminders.some((r) => r.content.includes("qwen3.8-flash-next"))).toBe(false);
  });

  it("follows a model switch and leaves the block out without a model", () => {
    const other = buildSystemPromptCacheBlocks({ ...base, model: promptModelOf(sonnet) }).blocks.join("\n");
    expect(other).toContain("`claude-sonnet-4-5`");
    expect(other).not.toContain("qwen3.8-flash-next");
    expect(buildSystemPromptCacheBlocks(base).blocks.join("\n")).not.toContain("# Your model");
  });
});

describe("the model block of sub-agents", () => {
  it("names the sub-agent's own model", () => {
    const s = buildSubagentSystemPrompt("/ws", true, 50, { model: promptModelOf(qwen) });
    expect(s).toContain("# Your model");
    expect(s).toContain("`qwen3.8-flash-next`");
  });

  it("a sub-agent on another model than the parent's is told its own", async () => {
    const prompts: string[] = [];
    const lm = new MockLanguageModelV3({
      doStream: async (o: { prompt: unknown }) => {
        prompts.push(JSON.stringify(o.prompt));
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "done" },
              { type: "text-end", id: "t" },
              { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } } },
            ] as never,
          }),
        };
      },
    });
    const run = createSubagentRunner({
      isTauri: false,
      workspace: "ws",
      model: sonnet,
      languageModel: lm,
      settings: { openrouter: { models: [qwen] } } as never,
      buildModel: () => lm,
      mainSystem: `parent system\n\n${modelIdentitySection(promptModelOf(sonnet))}`,
      getMessages: () => [],
      extraAgents: [],
      toolSession: newToolSession(),
      tools: {
        planMode: false,
        confirmBeforeWrite: false,
        allowPdf: false,
        allowImages: false,
        nativeToolImages: true,
        pathScope: { id: "ws", extraRoots: [] },
        extract: async () => "",
      },
      compatMaxOutputTokens: 8_000,
      isolateSubagents: false,
    });
    await run({ description: "look", prompt: "find it", subagentType: "Explore", model: qwen.id, reflect: false });
    await run({ description: "fork", prompt: "go on", subagentType: "", fork: true, model: qwen.id, reflect: false });
    await run({ description: "same", prompt: "check", subagentType: "Explore", reflect: false });
    for (const p of prompts.slice(0, 2)) {
      expect(p).toContain("qwen3.8-flash-next");
      expect(p).not.toContain("claude-sonnet-4-5");
    }
    expect(prompts[1]).toContain("parent system");
    expect(prompts[2]).toContain("`claude-sonnet-4-5`");
  });
});
