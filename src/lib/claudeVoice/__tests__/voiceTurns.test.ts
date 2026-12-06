import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { applyVoiceEvents, HEARD_ID } from "../voiceTurns";

const NOW = 1000;
const brief = (msgs: ChatMessage[]) => msgs.map((m) => [m.id === HEARD_ID ? "heard" : m.id, m.role, m.content, m.voice === true]);

describe("voice call turns", () => {
  it("shows what the user is saying in one bubble that follows the words", () => {
    let msgs = applyVoiceEvents([], [{ type: "heard", text: "Hola" }], NOW);
    msgs = applyVoiceEvents(msgs, [{ type: "heard", text: "Hola, ¿cómo estás?" }], NOW);
    expect(brief(msgs)).toEqual([["heard", "user", "Hola, ¿cómo estás?", true]]);
  });

  it("keeps the bubble last while an earlier reply is still being written", () => {
    const reply: ChatMessage = { id: "r1", role: "assistant", content: "Claro" };
    let msgs = applyVoiceEvents([], [{ type: "heard", text: "Espera" }], NOW);
    msgs = applyVoiceEvents([...msgs, reply], [{ type: "heard", text: "Espera, una cosa" }], NOW);
    expect(brief(msgs).map((m) => m[0])).toEqual(["r1", "heard"]);
  });

  it("drops the bubble once the sentence is sent or came to nothing", () => {
    const msgs = applyVoiceEvents([], [{ type: "heard", text: "eh" }, { type: "heard_end" }], NOW);
    expect(msgs).toEqual([]);
  });

  it("marks Claude's reply as spoken, once", () => {
    const reply: ChatMessage = { id: "r1", role: "assistant", content: "¡Hola!" };
    const once = applyVoiceEvents([reply], [{ type: "spoken", id: "r1" }], NOW);
    expect(once[0].voice).toBe(true);
    expect(applyVoiceEvents(once, [{ type: "spoken", id: "r1" }], NOW)).toBe(once);
  });
});
