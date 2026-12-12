import { describe, expect, it } from "vitest";
import { claudeCodeKeepsGoogleData, googleDataProviderOptions, historyHasGoogleData, keepsGoogleData, withheldGoogleNote } from "@/lib/googleDataPolicy";
import type { ModelInfo, ProviderId } from "@/lib/models";
import type { Settings } from "@/lib/settings";

const model = (provider: ProviderId, apiModel = "some-model"): ModelInfo =>
  ({ id: `${provider}:${apiModel}`, apiModel, name: apiModel, description: "", provider }) as ModelInfo;
const none = {} as Settings;

describe("where Gmail and Calendar data may go", () => {
  it("goes to APIs that don't train on what they receive, and to models on this computer", () => {
    for (const p of ["anthropic", "openai", "groq", "together", "ollama", "lmstudio", "openrouter", "vercel"] as ProviderId[]) {
      expect(keepsGoogleData(model(p), none), p).toBe(true);
    }
  });

  it("never goes to a provider whose tier or terms may train on it", () => {
    for (const p of ["google", "deepseek", "mistral", "moonshot", "minimax", "nvidia", "github-copilot", "zen", "codex-cli", "grok-cli", "antigravity-cli", "nyxs"] as ProviderId[]) {
      expect(keepsGoogleData(model(p), none), p).toBe(false);
    }
  });

  it("follows the address a provider is reached at", () => {
    expect(keepsGoogleData(model("custom"), { custom: { baseUrl: "http://localhost:8080/v1" } } as unknown as Settings)).toBe(true);
    expect(keepsGoogleData(model("custom"), { custom: { baseUrl: "https://llm.example.com/v1" } } as unknown as Settings)).toBe(false);
    expect(keepsGoogleData(model("anthropic"), { anthropic: { baseUrl: "https://proxy.example.com" } } as unknown as Settings)).toBe(false);
    expect(keepsGoogleData(model("groq"), { groq: { baseUrl: "https://api.groq.com/openai/v1" } } as unknown as Settings)).toBe(true);
    expect(keepsGoogleData(model("deepinfra", "google/gemini-2.5-pro"), none)).toBe(false);
  });

  it("lets Claude Code have it only under commercial terms", () => {
    expect(claudeCodeKeepsGoogleData({ subscriptionType: "max" })).toBe(false);
    expect(claudeCodeKeepsGoogleData({ subscriptionType: "pro" })).toBe(false);
    expect(claudeCodeKeepsGoogleData({ subscriptionType: "team" })).toBe(true);
    expect(claudeCodeKeepsGoogleData({ subscriptionType: "enterprise" })).toBe(true);
    expect(claudeCodeKeepsGoogleData({ authMethod: "api_key" })).toBe(true);
    expect(claudeCodeKeepsGoogleData(null)).toBe(false);
  });

  it("asks the gateways to route only to providers that don't train", () => {
    expect(googleDataProviderOptions(model("openrouter"))).toEqual({ openrouter: { provider: { data_collection: "deny" } } });
    expect(googleDataProviderOptions(model("vercel"))).toEqual({ vercel: { providerOptions: { gateway: { disallowPromptTraining: true } } } });
    expect(googleDataProviderOptions(model("anthropic"))).toBeUndefined();
  });

  it("tells a blocked model why Gmail isn't there, so it doesn't ask to connect it", () => {
    expect(withheldGoogleNote([])).toBe("");
    const note = withheldGoogleNote(["Gmail", "Google Calendar"]);
    expect(note).toContain("Gmail and Google Calendar");
    expect(note).toContain("Don't ask the user to connect them");
  });

  it("tells a chat that called Gmail from one that didn't", () => {
    expect(historyHasGoogleData([{ content: "read ⟦TOOL⟧search_threads⟦SEP⟧Gmail (MCP)⟦/TOOL⟧ done" }])).toBe(true);
    expect(historyHasGoogleData([{ content: "read ⟦TOOL⟧search⟦SEP⟧Linear (MCP)⟦/TOOL⟧ done" }, { content: "hi" }])).toBe(false);
  });
});
