// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cycleTranscriptView, getTranscriptView } from "@/lib/transcriptView";

describe("transcript view", () => {
  it("starts normal and cycles normal → focus → thinking → verbose → normal, remembering the choice", () => {
    expect(getTranscriptView()).toBe("normal");
    expect(cycleTranscriptView()).toBe("focus");
    expect(Object.values(localStorage).includes("focus")).toBe(true);
    expect(cycleTranscriptView()).toBe("thinking");
    expect(cycleTranscriptView()).toBe("verbose");
    expect(Object.values(localStorage).includes("verbose")).toBe(true);
    expect(cycleTranscriptView()).toBe("normal");
  });

  it("reads a saved focus view back after a restart, and falls back to normal on an unknown value", async () => {
    localStorage.setItem("nyxs.transcriptView.v1", "focus");
    vi.resetModules();
    expect((await import("@/lib/transcriptView")).getTranscriptView()).toBe("focus");

    localStorage.setItem("nyxs.transcriptView.v1", "compact");
    vi.resetModules();
    expect((await import("@/lib/transcriptView")).getTranscriptView()).toBe("normal");
  });
});
