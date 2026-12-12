import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("@/lib/settingsRuntime", async (orig) => ({
  ...(await orig<typeof import("@/lib/settingsRuntime")>()),
  getMergedSnapshot: () => fake.settings,
  settingsSnapshotFor: () => ({ merged: fake.settings, perSource: {}, projectTrusted: true }),
}));

const { buildSystemPromptBlocks, clearSystemPromptCache } = await import("@/lib/systemPrompt");
const { handleArtifactsMcp } = await import("@/lib/artifacts/artifactsMcp");
const { guideText } = await import("@/lib/cliGuide");
const { voiceSettings, voiceLanguageFor, VOICE_SPEEDS } = await import("@/lib/capabilitySettings");
const pick = (r: ReturnType<typeof voiceSettings>) => ({ language: r.language, voice: r.voice.id, speed: r.speed });

beforeEach(() => {
  fake.settings = {};
  clearSystemPromptCache();
});

const prompt = () => buildSystemPromptBlocks({ workspace: "E:/proj" }).join("\n");
const tools = async () =>
  ((await handleArtifactsMcp({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: { tools: unknown[] } }).result.tools;

describe("Settings › Capabilities", () => {
  it("gives the agents artifacts and visuals in the chat until each is turned off", async () => {
    expect(prompt()).toContain("# Visuals in the chat");
    expect((await tools()).length).toBeGreaterThan(0);
    fake.settings = { capabilities: { inlineVisuals: false, artifacts: false } };
    clearSystemPromptCache();
    expect(prompt()).not.toContain("# Visuals in the chat");
    expect(await tools()).toEqual([]);
  });

  it("leaves them out of the guide of the agents with their own CLI", () => {
    const base = { browser: false, sessions: true, chatTools: false };
    expect(guideText("grok", base)).toContain("# Visuals in the chat");
    expect(guideText("grok", { ...base, inlineVisuals: false })).not.toContain("# Visuals in the chat");
  });

  it("gives the agents with their own CLI the user's instructions", () => {
    const base = { browser: false, sessions: true, chatTools: false };
    expect(guideText("grok", { ...base, userProfile: "# About the user\nBe brief" })).toContain("# About the user\nBe brief");
  });
});

describe("Settings › Capabilities › Voice", () => {
  it("speaks the app's language with that language's first voice at normal speed, unless chosen otherwise", () => {
    expect(pick(voiceSettings("es-ES"))).toEqual({ language: "es", voice: "es-suave", speed: "normal" });
    expect(pick(voiceSettings("en-US"))).toEqual({ language: "en", voice: "buttery", speed: "normal" });
    fake.settings = { voice: { language: "en-GB", style: "airy", speed: "fast" } };
    expect(pick(voiceSettings("es-ES"))).toEqual({ language: "en-GB", voice: "airy", speed: "fast" });
    expect(VOICE_SPEEDS.fast).toBe(1.2);
  });

  it("keeps each language to its own voices", () => {
    // A voice of another language falls back to the chosen language's first one.
    fake.settings = { voice: { language: "fr", style: "buttery", speed: "warp" } };
    expect(pick(voiceSettings("es-ES"))).toEqual({ language: "fr", voice: "fr-douce", speed: "normal" });
    expect(voiceSettings("es-ES").voice.preview).toMatch(/^https:\/\/assets\.claude\.ai\/voice\/selection\/fr-douce-v\d+\.mp3$/);
  });

  it("matches a language by its code, then by its base language, else English", () => {
    expect(voiceLanguageFor("pt-BR").code).toBe("pt-BR");
    expect(voiceLanguageFor("es-MX").code).toBe("es");
    expect(voiceLanguageFor("de-CH").code).toBe("de");
    expect(voiceLanguageFor("xx").code).toBe("en");
  });
});
