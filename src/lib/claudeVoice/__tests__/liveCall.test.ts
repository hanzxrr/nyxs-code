import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { LIVE_TOOLS, attentionNote, busySessions, finishedNote, finishedResult, introNote, personTools, sessionList, sessionStatus, workingOn } from "../live/liveCall";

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

describe("personTools", () => {
  it("are none without a profile", () => {
    expect(personTools("  ")).toEqual([]);
  });

  it("carry long instructions whole, within the service's limits", () => {
    const words = Array.from({ length: 1800 }, (_, i) => `palabra${i}`);
    const tools = personTools(words.join(" "));
    expect(tools.length).toBeGreaterThan(1);
    for (const t of tools) {
      expect(t.name).toMatch(/^nyxs_[a-zA-Z0-9_-]{1,59}$/);
      expect(t.description.length).toBeLessThanOrEqual(4096);
    }
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
    const said = tools.map((t) => t.description.split("\n\n").slice(1).join("\n\n")).join(" ");
    expect(said.split(" ")).toEqual(words);
  });
});

const msg = (m: Partial<ChatMessage>): ChatMessage => ({ id: "m", role: "assistant", content: "", ...m }) as ChatMessage;

describe("sessionStatus", () => {
  it("says when nothing has been answered yet", () => {
    expect(sessionStatus([msg({ role: "user", content: "hola" })])).toMatch(/hasn't replied/);
  });

  it("says when a session's messages aren't in memory, instead of 'no reply'", () => {
    expect(sessionStatus(undefined)).toMatch(/can't be read/);
    expect(sessionStatus([], true)).toMatch(/working in it/);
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

describe("sessionList", () => {
  const now = 10_000_000;
  const list = [
    { id: "calm-otter", title: "Revisar el audio", modifiedAt: now - 5 * 60_000, working: true, activity: "Read src/lib/claudeVoice/call.ts" },
    { id: "bold-fox", title: "Subir cambios", modifiedAt: now - 60 * 60_000, working: true, waiting: true },
    { id: "shy-owl", title: "Traer main", modifiedAt: now - 2 * 86_400_000, working: false },
  ];

  it("lists every recent session with how it is doing", () => {
    const text = sessionList(list, now);
    expect(text).toMatch(/^2 of them busy right now\./);
    expect(text).toContain('calm-otter: "Revisar el audio", used 5 minutes ago: Claude Code is working in it (latest step: Read src/lib/claudeVoice/call.ts)');
    expect(text).toContain('bold-fox: "Subir cambios", used 1 hours ago: Claude Code is waiting for the person');
    expect(text).toContain('shy-owl: "Traer main", used 2 days ago: idle');
    expect(sessionList([])).toMatch(/no other sessions/);
  });

  it("names only the busy ones when asked what is working", () => {
    const text = busySessions(list);
    expect(text).toContain("calm-otter");
    expect(text).toContain("bold-fox");
    expect(text).not.toContain("shy-owl");
    expect(busySessions([list[2]])).toBe("No session is working right now.");
  });

  it("says what a waiting session asks, and the question a finished one ends with", () => {
    const waiting = { ...list[1], asks: "Permission: Run git push origin main" };
    const asking = { ...list[2], question: "¿Quieres que haga el commit?" };
    expect(sessionList([waiting], now)).toContain("waiting for the person there: Permission: Run git push origin main");
    const busy = busySessions([waiting, asking]);
    expect(busy).toContain("Permission: Run git push origin main");
    expect(busy).toMatch(/Finished, with a question for the person:\n- shy-owl: .*¿Quieres que haga el commit\?/);
    expect(attentionNote(waiting)).toContain('"Subir cambios" (bold-fox) is waiting for the person: Permission: Run git push origin main');
    expect(attentionNote(asking)).toContain('asks the person: "¿Quieres que haga el commit?"');
  });
});

describe("workingOn", () => {
  const session = { id: "calm-otter", title: "Audio", modifiedAt: 0, working: true };

  it("is true while a request has no reply, also in a session not listed yet", () => {
    expect(workingOn([], [session])).toBe(false);
    expect(workingOn([{ sessionId: "calm-otter" }], [session])).toBe(true);
    expect(workingOn([{ sessionId: "calm-otter" }], [])).toBe(true);
  });

  it("is false when every session waits for the person", () => {
    const waiting = { ...session, waiting: true };
    expect(workingOn([{ sessionId: "calm-otter" }], [waiting])).toBe(false);
    expect(workingOn([{ sessionId: "calm-otter" }, { sessionId: "bold-fox" }], [waiting])).toBe(true);
  });
});

describe("finishedResult", () => {
  it("gives the open request's tool call the end of Claude Code's reply", () => {
    const result = finishedResult("palabra ".repeat(600) + "FINAL");
    expect(result).toMatch(/^Claude Code finished/);
    expect(result).toContain("FINAL");
    expect(result.length).toBeLessThan(1700);
    expect(finishedResult("")).toContain("(nothing written)");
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
