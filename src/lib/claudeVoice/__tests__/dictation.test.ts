import { describe, expect, it } from "vitest";
import { ClaudeTranscript } from "../dictation";

describe("ClaudeTranscript", () => {
  it("replaces the utterance being heard and locks it at each endpoint", () => {
    const t = new ClaudeTranscript();
    t.push({ type: "TranscriptInterim", data: "hola" });
    t.push({ type: "TranscriptInterim", data: "hola qué tal" });
    expect(t.text).toBe("hola qué tal");
    expect(t.push({ type: "TranscriptEndpoint" })).toBe(true);
    t.push({ type: "TranscriptText", data: "arregla el login" });
    expect(t.text).toBe("hola qué tal arregla el login");
  });

  it("keeps the last words when no endpoint follows them", () => {
    const t = new ClaudeTranscript();
    t.push({ type: "TranscriptInterim", data: "abre el archivo" });
    t.push({ type: "TranscriptInterim", data: "" });
    expect(t.text).toBe("abre el archivo");
  });
});
