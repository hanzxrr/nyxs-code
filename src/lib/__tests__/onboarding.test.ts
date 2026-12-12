import { afterEach, describe, expect, it, vi } from "vitest";
import { systemLanguage } from "../onboarding";
import { MAX_INSTRUCTIONS, userProfilePrompt } from "../prompts/userProfile";

afterEach(() => vi.unstubAllGlobals());

describe("systemLanguage", () => {
  it("picks the app's language that matches the system's, by region or by language", () => {
    vi.stubGlobal("navigator", { languages: ["es-MX", "en-US"], language: "es-MX" });
    expect(systemLanguage()).toBe("es-ES");
    vi.stubGlobal("navigator", { languages: ["pt-BR"], language: "pt-BR" });
    expect(systemLanguage()).toBe("pt-BR");
  });

  it("is null when the app doesn't speak it", () => {
    vi.stubGlobal("navigator", { languages: ["nl-NL"], language: "nl-NL" });
    expect(systemLanguage()).toBeNull();
  });
});

describe("userProfilePrompt", () => {
  it("is empty without a profile", () => {
    expect(userProfilePrompt(undefined)).toBe("");
    expect(userProfilePrompt({ displayName: "  " })).toBe("");
  });

  it("tells the agent the name, the work and the user's own instructions", () => {
    const prompt = userProfilePrompt({ displayName: "Ana", workRole: "education", customInstructions: "Usa ejemplos cortos." });
    expect(prompt).toContain("# About the user");
    expect(prompt).toContain("Their name is Ana.");
    expect(prompt).toContain("explain the why");
    expect(prompt).toContain("Usa ejemplos cortos.");
  });

  it("gives the instructions whole, as long as the field lets them be", () => {
    const long = `${"x".repeat(MAX_INSTRUCTIONS - 4)} fin`;
    expect(userProfilePrompt({ customInstructions: long }).endsWith(long)).toBe(true);
  });

  it("falls back to the full name and ignores an unknown role", () => {
    const prompt = userProfilePrompt({ fullName: "Ana Pérez", workRole: "other" });
    expect(prompt).toBe("# About the user\nTheir name is Ana Pérez. Call them that when you address them, without overdoing it.");
  });
});
