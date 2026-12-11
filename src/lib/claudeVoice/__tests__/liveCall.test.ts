import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { LIVE_TOOLS, finishedNote, introNote, sessionStatus } from "../live/liveCall";

describe("the call's tools", () => {
  it("fit the voice service's rules for client tools", () => {
    for (const t of LIVE_TOOLS) {
      // Names need a namespace and at most 64 characters on the WebRTC route.
      expect(t.name).toMatch(/^nyxs_[a-zA-Z0-9_-]{1,59}$/);
      expect(t.description.length).toBeLessThanOrEqual(4096);
      expect(JSON.stringify(t.input_schema).length).toBeLessThanOrEqual(16384);
      expect(t.input_schema.type).toBe("object");
    }
    expect(new Set(LIVE_TOOLS.map((t) => t.name)).size).toBe(LIVE_TOOLS.length);
  });

  it("tell the assistant which session it is about", () => {
    const note = introNote({ title: "Login fix", project: "optimicer" });
    expect(note).toContain('"Login fix"');
    expect(note).toContain('"optimicer"');
    for (const t of LIVE_TOOLS) expect(note).toContain(t.name);
    expect(introNote(null)).not.toContain("session \"");
  });
});

const msg = (m: Partial<ChatMessage>): ChatMessage => ({ id: "m", role: "assistant", content: "", ...m }) as ChatMessage;

describe("sessionStatus", () => {
  it("says when nothing has been answered yet", () => {
    expect(sessionStatus([msg({ role: "user", content: "hola" })])).toMatch(/hasn't replied/);
    expect(sessionStatus(undefined)).toMatch(/hasn't replied/);
  });

  it("says it is working, with its latest steps and the end of its reply", () => {
    const status = sessionStatus([
      msg({ role: "user", content: "arregla el login" }),
      msg({
        streaming: true,
        content: "Estoy revisando el formulario.",
        toolData: { a: { name: "Read", detail: "src/login.tsx" }, b: { name: "Bash", detail: "npm test", streaming: true } } as ChatMessage["toolData"],
      }),
    ]);
    expect(status).toMatch(/working right now/);
    expect(status).toContain("- Read: src/login.tsx");
    expect(status).toContain("- Bash: npm test (running)");
    expect(status).toContain("Estoy revisando el formulario.");
  });

  it("says a finished reply is finished", () => {
    expect(sessionStatus([msg({ content: "Listo." })])).toMatch(/isn't working right now/);
  });
});

describe("finishedNote", () => {
  it("gives the assistant the request and the reply's last words", () => {
    const long = "palabra ".repeat(600) + "FINAL";
    const note = finishedNote("arregla el login", long);
    expect(note).toContain('"arregla el login"');
    expect(note).toContain("FINAL");
    expect(note.length).toBeLessThan(1900);
  });

  it("says so when the reply wrote nothing", () => {
    expect(finishedNote("x", "")).toContain("(nothing written)");
  });
});
