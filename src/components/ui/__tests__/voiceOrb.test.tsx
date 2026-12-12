// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CallState } from "@/lib/claudeVoice/call";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { VoiceOrb } from "../chat-input/VoiceOrb";

const idle: CallState = { chatId: "c", phase: "listening", muted: false, working: false, level: 0, caption: "", error: null };
let call = idle;
vi.mock("@/lib/claudeVoice/call", () => ({ useVoiceCall: () => call }));

function show(patch: Partial<CallState>) {
  call = { ...idle, ...patch };
  const { container } = render(<VoiceOrb chatId="c" />);
  return { note: container.querySelector("[role=status]")?.textContent ?? null, look: container.querySelector("[data-voice-orb]")?.getAttribute("data-voice-orb"), text: container.textContent };
}

describe("VoiceOrb", () => {
  afterEach(cleanup);
  const label = getTranslations(getLanguage()).chatInput.voiceWorking;

  it("says it is working while Claude Code has a request and nobody talks", () => {
    expect(show({ working: true })).toMatchObject({ note: label, look: "working" });
  });

  it("says it while Claude thinks of its answer", () => {
    expect(show({ phase: "thinking" })).toMatchObject({ note: label, look: "working" });
  });

  it("gives way to what is being said", () => {
    expect(show({ working: true, caption: "hola" })).toMatchObject({ note: null, text: "hola" });
    cleanup();
    expect(show({ working: true, phase: "speaking", level: 0.4 })).toMatchObject({ note: null, look: "speaking" });
  });

  it("keeps the note through a noise that isn't words", () => {
    expect(show({ working: true, level: 0.3 })).toMatchObject({ note: label, look: "talking" });
  });

  it("says nothing when there is no work", () => {
    expect(show({})).toMatchObject({ note: null, look: "quiet" });
  });
});
